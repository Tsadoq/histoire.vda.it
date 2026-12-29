import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { expect, test as base } from '@playwright/test';
import sharp from 'sharp';
import { checkOut, type Editor, plainEnv, removeCheckout } from '../checkout';

const script = fileURLToPath(new URL('../../scripts/inspect.ts', import.meta.url));

/** A screenshot as the service gets it. */
interface Picture {
  /** The address in the text before the picture. */
  page: string;
  /** The number in that text, by which an answer names the picture. */
  number: number;
  width: number;
  height: number;
  content: string;
  /** 1 when the service sees this very picture for the first time. */
  look: number;
  /** Its place among the pictures of its page that the service has seen, from 0. */
  place: number;
}

interface Fault {
  /** Of the kinds that the request offers. */
  kind: 0 | 1;
  description: string;
}

type Reply = { status?: number; body: object } | 'cut the connection' | 'say nothing';
/** `answer` writes an answer in the form that the request asks for. */
type Service = (pictures: Picture[], answer: (faultOf: (picture: Picture) => Fault | undefined) => Reply) => Reply;

const message = (content: object[], stopReason = 'end_turn'): Reply => ({
  body: {
    id: 'msg_013Zva2CMHLNnXjNJJKqJ2EF',
    type: 'message',
    role: 'assistant',
    model: 'claude-sonnet-5-6',
    content,
    stop_reason: stopReason,
    stop_sequence: null,
    stop_details: null,
    usage: { input_tokens: 2095, output_tokens: 503 },
  },
});
// The model thinks first, and its thoughts come back empty.
const text = (text: string, stopReason?: string) =>
  message([{ type: 'thinking', thinking: '', signature: 'c2lnbmF0dXJl' }, { type: 'text', text, citations: null }], stopReason);
const error = (status: number, type: string, text: string): Reply => ({
  status,
  body: { type: 'error', error: { type, message: text }, request_id: 'req_011CSHoEeqs5C35K2UUqR7Fy' },
});

// A limit that the owner sets answers 400, unlike the limit of the account's tier.
const spentLimit = error(
  400,
  'invalid_request_error',
  'You have reached your specified workspace API usage limits. You will regain access on 2027-01-01 at 00:00 UTC.',
);

/** What the type check cannot see in a request. The real service refuses it like a spent limit, so no run would ever look. */
function wrongIn(body: any): string | undefined {
  if (body.model !== 'claude-sonnet-5-6') return `model: ${body.model} is not known here`;
  if (body.thinking && body.thinking.type !== 'adaptive') return `thinking.type.${body.thinking.type} is not supported for this model`;
  if (body.messages.at(-1).role !== 'user') return 'The conversation must end with a user message.';
  const { schema } = body.output_config.format;
  const wrong = wrongInSchema(schema);
  if (wrong) return `output_config.format.schema: ${wrong}`;

  // These two it takes. But an answer in one piece is sent, and paid, again when it takes more than five minutes.
  if (!body.stream) return 'stream: this stand-in answers in a stream only';
  const { kind } = schema.properties.faults.items.properties;
  const unexplained = kind.enum.filter((name: string) => !JSON.stringify(body.system ?? '').includes(`- ${name}: `));
  if (unexplained.length > 0) return `system: does not explain ${unexplained}`;
}

function wrongInSchema(schema: any): string | undefined {
  if (schema.type === 'object' && schema.additionalProperties !== false) return 'additionalProperties must be false';
  const unknown = ['minimum', 'maximum', 'multipleOf', 'maxItems', 'oneOf', 'not', 'nullable'].find((key) => key in schema);
  if (unknown) return `${unknown} is not supported`;
  const parts = [...Object.values(schema.properties ?? {}), ...(schema.items ? [schema.items] : [])];
  return parts.map(wrongInSchema).find(Boolean);
}

/** An answer as the events of a stream. */
function streamOf({ content, stop_reason, stop_details, usage, ...start }: any): string {
  const events: { type: string; [key: string]: unknown }[] = [
    { type: 'message_start', message: { ...start, content: [], stop_reason: null, stop_details: null, usage: { ...usage, output_tokens: 1 } } },
  ];
  for (const [index, block] of content.entries()) {
    const [empty, delta] =
      block.type === 'text'
        ? [{ ...block, text: '' }, { type: 'text_delta', text: block.text }]
        : [{ ...block, signature: '' }, { type: 'signature_delta', signature: block.signature }];
    events.push({ type: 'content_block_start', index, content_block: empty });
    events.push({ type: 'content_block_delta', index, delta });
    events.push({ type: 'content_block_stop', index });
  }
  events.push({ type: 'message_delta', delta: { stop_reason, stop_sequence: null, stop_details }, usage });
  events.push({ type: 'message_stop' });
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');
}

const signInEnv = {
  ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'request-token-of-the-test',
  ANTHROPIC_FEDERATION_RULE_ID: 'fdrl_test',
  ANTHROPIC_ORGANIZATION_ID: '00000000-0000-4000-8000-000000000000',
  ANTHROPIC_SERVICE_ACCOUNT_ID: 'svac_test',
  ANTHROPIC_WORKSPACE_ID: 'wrkspc_test',
};

interface SignIn {
  /** What GitHub answers instead of a token for the job. */
  github?: Reply;
  /** What Anthropic answers instead of a token for that token. */
  exchange?: Reply;
  /** How long a token of Anthropic lives, in seconds. */
  lifetime?: number;
}

/** The two services of the sign-in. They throw where the real ones refuse. */
function signInServices({ github, exchange, lifetime = 600 }: SignIn) {
  const unused = new Set<string>();
  const accessTokens = new Set<string>();
  const secrets = [signInEnv.ACTIONS_ID_TOKEN_REQUEST_TOKEN];
  const bearer = ({ authorization = '' }: IncomingHttpHeaders) => /^bearer (.+)$/i.exec(authorization)?.[1] ?? '';

  return {
    secrets,
    tokenOfGitHub(method: string, address: URL, headers: IncomingHttpHeaders): Reply {
      if (method !== 'GET') throw new Error(`GitHub: ${method} is not known here`);
      if (address.searchParams.get('api-version') !== '2.0') throw new Error('GitHub: the address has lost its own query');
      if (bearer(headers) !== signInEnv.ACTIONS_ID_TOKEN_REQUEST_TOKEN) throw new Error('GitHub: not the token of the job');
      if (github) return github;
      // Without an audience in the request it is the owner of the repository.
      const aud = address.searchParams.get('audience') ?? 'https://github.com/owner';
      const parts = [{ alg: 'RS256', kid: 'test' }, { aud, jti: randomUUID() }, 'signature'];
      const token = parts.map((part) => Buffer.from(JSON.stringify(part)).toString('base64url')).join('.');
      unused.add(token);
      secrets.push(token);
      return { body: { value: token } };
    },
    tokenOfAnthropic({ assertion, ...rest }: any): Reply {
      expect(rest, 'the exchange').toEqual({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        federation_rule_id: signInEnv.ANTHROPIC_FEDERATION_RULE_ID,
        organization_id: signInEnv.ANTHROPIC_ORGANIZATION_ID,
        service_account_id: signInEnv.ANTHROPIC_SERVICE_ACCOUNT_ID,
        workspace_id: signInEnv.ANTHROPIC_WORKSPACE_ID,
      });
      if (!unused.delete(assertion)) throw new Error('exchange: this token is not from GitHub, or was used before');
      const { aud } = JSON.parse(Buffer.from(assertion.split('.')[1], 'base64url').toString());
      if (aud !== 'https://api.anthropic.com') throw new Error(`exchange: the token is for ${aud}`);
      if (exchange) return exchange;
      const token = `sk-ant-oat01-${randomUUID()}`;
      accessTokens.add(token);
      secrets.push(token);
      return { body: { access_token: token, token_type: 'Bearer', expires_in: lifetime, scope: 'workspace:inference' } };
    },
    check(headers: IncomingHttpHeaders) {
      if (headers['x-api-key'] || !accessTokens.has(bearer(headers))) throw new Error('messages: not signed in with a token of the exchange');
    },
  };
}

type Sent = Omit<Picture, 'look' | 'place'>;

async function picturesIn(body: any): Promise<Sent[]> {
  const pictures: Sent[] = [];
  const blocks = body.messages.flatMap(({ content }: any) => content);
  const largest = blocks.filter(({ type }: any) => type === 'image').length > 20 ? 3000 : 8000;
  let label = '';
  for (const block of blocks) {
    if (block.type === 'text') label = block.text;
    if (block.type !== 'image') continue;
    if (block.source.type !== 'base64') throw new Error('image.source: this stand-in takes base64 only');
    const data = Buffer.from(block.source.data, 'base64');
    const { format, width, height } = await sharp(data).metadata();
    if (block.source.media_type !== `image/${format}`) throw new Error(`image.source.media_type: this is ${format}`);
    if (data.length > 7_500_000 || Math.max(width, height) > largest) throw new Error('image: too large');
    const [, number, page] = /(\d+)[^/]*\/((?:it|fr|en)\/[\w/-]*)/.exec(label) ?? [];
    if (!page) throw new Error('the text before an image does not give its number and then its page, such as /it/credits/');
    pictures.push({ page, number: Number(number), width, height, content: createHash('sha256').update(data).digest('hex') });
    // Each picture has a text of its own.
    label = '';
  }
  if (pictures.length === 0) throw new Error('no image');
  return pictures;
}

/** Adds what the service knows from the pictures before. */
function compare(sent: Sent[], seen: Picture[]): Picture[] {
  const pictures: Picture[] = [];
  for (const picture of sent) {
    const before = [...seen, ...pictures];
    const looks = before.filter(({ content }) => content === picture.content);
    const ofPage = new Set(before.filter(({ page }) => page === picture.page).map(({ content }) => content));
    pictures.push({ ...picture, look: looks.length + 1, place: looks[0]?.place ?? ofPage.size });
  }
  return pictures;
}

interface Inspection {
  status: number | null;
  printed: string;
  /** Every picture that the service has seen, in this order. */
  seen: Picture[];
  /** To the service that looks, without the sign-in. */
  requests: number;
  /** How often a token of GitHub was sent to Anthropic. */
  exchanges: number;
  /** From the first request, also one of the sign-in, to the end, in milliseconds. */
  waited: number;
}

const test = base.extend<{
  inspect: (
    change: (editor: Editor) => void,
    service: Service,
    env?: Record<string, string | undefined>,
    signIn?: SignIn,
  ) => Promise<Inspection>;
}>({
  inspect: async ({ baseURL }, use) => {
    const cleanUps: (() => void)[] = [];
    await use(async (change, service, env = {}, signIn = {}) => {
      const seen: Picture[] = [];
      const problems: string[] = [];
      const { secrets, ...services } = signInServices(signIn);
      let requests = 0;
      let exchanges = 0;
      let firstRequest = 0;

      const server = createServer(async (request, response) => {
        firstRequest ||= Date.now();
        const address = new URL(request.url!, 'http://stub');
        const asked = `${request.method} ${address.pathname}`;
        if (asked === 'POST /v1/messages') requests += 1;
        if (asked === 'POST /v1/oauth/token') exchanges += 1;
        const chunks: Buffer[] = [];
        for await (const chunk of request) chunks.push(chunk);
        const body = () => JSON.parse(Buffer.concat(chunks).toString());

        const look = async (body: any): Promise<Reply> => {
          services.check(request.headers);
          const wrong = wrongIn(body);
          if (wrong) throw new Error(wrong);
          const sent = await picturesIn(body);
          // From here to the end nothing waits, so that requests at the same time are counted one after the other.
          const pictures = compare(sent, seen);

          const kinds = body.output_config.format.schema.properties.faults.items.properties.kind.enum;
          const reply = service(pictures, (faultOf) => {
            const faults = pictures.flatMap((picture) => {
              const fault = faultOf(picture);
              return fault ? [{ image: picture.number, kind: kinds[fault.kind], description: fault.description }] : [];
            });
            return text(JSON.stringify({ faults }));
          });
          // What gets no answer was not looked at, and can be sent again.
          if (typeof reply === 'object' && !reply.status) seen.push(...pictures);
          return reply;
        };

        let reply: Reply;
        try {
          if (address.pathname === '/github/token') reply = services.tokenOfGitHub(request.method!, address, request.headers);
          else if (asked === 'POST /v1/oauth/token') reply = services.tokenOfAnthropic(body());
          else if (asked === 'POST /v1/messages') reply = await look(body());
          else throw new Error(`${asked} is not known here`);
        } catch (problem) {
          problems.push(String(problem));
          reply = error(400, 'invalid_request_error', String(problem));
        }

        if (reply === 'say nothing') return;
        if (reply === 'cut the connection') return void request.socket.destroy();
        const inStream = asked === 'POST /v1/messages' && !reply.status;
        response.writeHead(reply.status ?? 200, { 'content-type': inStream ? 'text/event-stream' : 'application/json' });
        response.end(inStream ? streamOf(reply.body) : JSON.stringify(reply.body));
      });
      server.listen(0, '127.0.0.1');
      await once(server, 'listening');
      cleanUps.push(() => (server.closeAllConnections(), server.close()));

      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const child = spawn('node', [script], {
        cwd: checkOut(change),
        env: {
          ...Object.fromEntries(Object.entries(plainEnv).filter(([name]) => !/^(ANTHROPIC|ACTIONS)_/.test(name))),
          GITHUB_ACTIONS: 'true',
          SITE_URL: baseURL!,
          ...signInEnv,
          ACTIONS_ID_TOKEN_REQUEST_URL: `${origin}/github/token?api-version=2.0`,
          ANTHROPIC_BASE_URL: origin,
          ...env,
        },
      });
      cleanUps.push(() => child.kill());
      let printed = '';
      child.stdout.on('data', (part) => (printed += part));
      child.stderr.on('data', (part) => (printed += part));
      const [status] = await once(child, 'close');

      // Such a request ends like a spent limit, so without this every test of a failing service would pass.
      expect(problems, 'requests that the real service refuses').toEqual([]);
      // Everyone can read the log. GitHub hides what a line with `add-mask` names.
      const log = printed.replace(/^::add-mask::.*$/gm, '');
      expect(secrets.filter((secret) => log.includes(secret)), 'tokens in the log').toEqual([]);
      return { status, printed, seen, requests, exchanges, waited: firstRequest && Date.now() - firstRequest };
    });
    for (const cleanUp of cleanUps.toReversed()) cleanUp();
  },
});

test.skip(({ browserName }) => browserName !== 'chromium', 'the inspection opens a browser of its own');
test.skip(({ viewport }) => viewport!.width < 500, 'the inspection sets the sizes itself');
test.describe.configure({ timeout: 60_000 });
test.afterAll(removeCheckout);

const credits: (editor: Editor) => void = ({ reword }) => reword('credits.intro');
// Short pages, for the tests in which only the answer matters.
const notFound: (editor: Editor) => void = ({ reword }) => reword('notFound.text');
const noFaults: Service = (_, answer) => answer(() => undefined);

/** A line that GitHub shows on the page of the run, and that does not make it red. */
const notice = (text = '') => new RegExp(`^::(notice|warning)\\b.*${text}`, 'm');
const failure = (text = '') => new RegExp(`^::error\\b.*${text}`, 'm');

test('every touched page is seen on a desktop and a phone, a long one at four or more scroll positions', async ({ inspect, page: browserPage }) => {
  test.setTimeout(180_000);

  const { status, printed, seen } = await inspect(({ touch }) => touch('src/styles/base.css'), noFaults);

  expect({ status, printed }).toEqual({ status: 0, printed: expect.not.stringMatching(failure()) });
  const screens = { desktop: 1440 / 900, phone: 390 / 844 };
  const pages = ['', 'credits/', 'noms-et-origines/', '404'];
  const pageOf = new Map<string, string>();
  for (const page of ['it', 'fr', 'en'].flatMap((language) => pages.map((path) => `${language}/${path}`))) {
    for (const [screen, ratio] of Object.entries(screens)) {
      const pictures = seen.filter((picture) => picture.page === page && Math.abs(picture.width / picture.height - ratio) < 0.01);
      const different = new Set(pictures.map(({ content }) => content));
      const isLong = page.endsWith('/credits/') || page.length === 3;
      expect(different.size, `pictures of /${page} on a ${screen}`).toBeGreaterThanOrEqual(isLong ? 4 : 1);
      // The same picture under two names would show a page that was not opened.
      for (const content of different) {
        expect(pageOf.get(content) ?? `/${page} ${screen}`).toBe(`/${page} ${screen}`);
        pageOf.set(content, `/${page} ${screen}`);
      }
    }
  }
  expect(new Set(seen.map(({ page }) => page)).size).toBe(12);

  await browserPage.goto('/it/');
  const scenes = await browserPage.locator('.journey .scene').count();
  const ofHome = seen.filter(({ page, width }) => page === 'it/' && width === 1440);
  expect(new Set(ofHome.map(({ content }) => content)).size, 'a picture of each scene and one of the end').toBe(scenes + 1);

  await browserPage.goto('/it/credits/');
  await browserPage.evaluate(() => document.fonts.ready);
  await browserPage.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const end = createHash('sha256').update(await browserPage.screenshot({ type: 'webp' })).digest('hex');
  expect(seen.map(({ content }) => content), 'a picture of the end of the page').toContain(end);
});

test('a change that no page shows sends nothing', async ({ inspect }) => {
  const { status, requests } = await inspect(({ touch }) => touch('README.md'), noFaults);

  expect({ status, requests }).toEqual({ status: 0, requests: 0 });
});

test('a fault that both looks report fails the change, and the message says where and what', async ({ inspect }) => {
  const { status, printed } = await inspect(credits, (_, answer) =>
    answer(({ page, place }) => (page === 'it/credits/' && place === 0 ? { kind: 0, description: 'The title is cut off.' } : undefined)),
  );

  expect({ status, printed }).toEqual({ status: 1, printed: expect.stringMatching(failure('/it/credits/')) });
  expect(printed).toMatch(failure('The title is cut off\\.'));
});

test('a fault that only the first look reports passes with a notice', async ({ inspect }) => {
  const { status, printed, seen } = await inspect(credits, (_, answer) =>
    answer(({ page, place, look }) =>
      page === 'it/credits/' && place === 0 && look === 1
        ? // GitHub reads each line on its own, so the second one must not become a message of the run.
          { kind: 0, description: 'The title is cut off.\n::error::So is the text.' }
        : undefined,
    ),
  );

  expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice('The title is cut off\\.')) });
  expect(printed).not.toMatch(failure());
  expect(new Set(seen.map(({ page }) => page))).toEqual(new Set(['it/credits/', 'fr/credits/', 'en/credits/']));
  // Only the suspicious picture is looked at, and paid, again.
  expect(seen.filter(({ look }) => look > 1)).toMatchObject([{ page: 'it/credits/', place: 0, look: 2 }]);
});

test('what one look says twice, or of a picture that does not exist, passes with a notice', async ({ inspect }) => {
  const { status, printed } = await inspect(notFound, ([picture]) =>
    text(
      JSON.stringify({
        faults: picture!.look > 1 ? [] : [1, 1, 99].map((image) => ({ image, kind: 'overlap', description: `The menu lies on title ${image}.` })),
      }),
    ),
  );

  expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice('The menu lies on title 1\\.')) });
  expect(printed).toMatch(notice('The menu lies on title 99\\.'));
  expect(printed).not.toMatch(failure());
});

test('a service that is overloaded for a moment is asked again', async ({ inspect }) => {
  let asked = 0;
  const { status, printed, seen } = await inspect(notFound, (_, answer) =>
    asked++ === 0 ? error(529, 'overloaded_error', 'Overloaded') : answer(() => undefined),
  );

  expect({ status, printed }).toEqual({ status: 0, printed: expect.not.stringMatching(notice()) });
  expect(seen.length).toBeGreaterThan(0);
});

test('another kind in the same picture, or the same kind in another picture, is another fault', async ({ inspect }) => {
  const { status, printed } = await inspect(credits, (_, answer) =>
    answer(({ page, place, look }) => {
      if (place !== 0) return;
      if (look === 1 && page === 'it/credits/') return { kind: 0, description: 'The title is cut off.' };
      if (look === 1 && page === 'fr/credits/') return { kind: 1, description: 'The menu lies on the title.' };
      if (look === 2 && page === 'it/credits/') return { kind: 1, description: 'The links lie on the text.' };
    }),
  );

  expect({ status, printed }).toEqual({ status: 0, printed: expect.not.stringMatching(failure()) });
  for (const doubtful of ['The title is cut off', 'The menu lies on the title', 'The links lie on the text']) {
    expect(printed).toMatch(notice(doubtful));
  }
});

test('a spent monthly limit does not block the change, and the notice says when it ends', async ({ inspect }) => {
  const { status, printed } = await inspect(notFound, () => spentLimit);

  expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice('2027-01-01')) });
  expect(printed).not.toMatch(failure());
});

test('a limit that is spent between the two looks leaves the fault doubtful', async ({ inspect }) => {
  const { status, printed } = await inspect(credits, (pictures, answer) =>
    pictures.some(({ look }) => look === 2)
      ? spentLimit
      : answer(({ page, place }) => (page === 'it/credits/' && place === 0 ? { kind: 0, description: 'The title is cut off.' } : undefined)),
  );

  expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice('2027-01-01')) });
  expect(printed).toMatch(notice('The title is cut off\\.'));
  // The first look took place.
  expect(printed).not.toMatch(/nobody looked/i);
  expect(printed).not.toMatch(failure());
});

for (const [name, reply, reason] of [
  // The change is not at fault, and nobody could merge until the owner repairs the sign-in.
  ['the service does not take the token', error(401, 'authentication_error', 'Invalid bearer token'), 'Invalid bearer token'],
  ['the service is overloaded', error(529, 'overloaded_error', 'Overloaded'), 'Overloaded'],
  ['the service words its error in another form', { status: 400, body: { error: { message: { text: 'Wrong' } } } }, 'Wrong'],
  ['the connection breaks', 'cut the connection', ''],
  ['the model refuses', message([], 'refusal'), '[Rr]efus'],
  ['the answer is cut off', text('{"faults": [{"image": 1, "kind": "', 'max_tokens'), 'max_tokens'],
  ['the answer is no JSON', text('I see no faults.'), ''],
  ['the answer has another form', text('{"faults": "none"}'), ''],
] satisfies [string, Reply, string][]) {
  test(`the change is not blocked when ${name}`, async ({ inspect }) => {
    const { status, printed, requests } = await inspect(notFound, () => reply);

    expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice(reason)) });
    expect(printed).not.toMatch(failure());
    expect(requests).toBeGreaterThan(0);
  });
}

for (const [name, service, signIn] of [
  ['the service', () => 'say nothing', {}],
  ['GitHub', noFaults, { github: 'say nothing' }],
  ['the exchange of the tokens', noFaults, { exchange: 'say nothing' }],
] satisfies [string, Service, SignIn][]) {
  test(`the inspection waits only so long when ${name} never answers`, async ({ inspect }) => {
    const { status, printed, seen, waited } = await inspect(notFound, service, { INSPECTION_SECONDS: '3' }, signIn);

    expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice()) });
    expect(seen).toEqual([]);
    expect(waited).toBeGreaterThan(0);
    // All attempts together, not each of them.
    expect(waited).toBeLessThan(8_000);
  });
}

// Not the service failed but the tested build, and nobody has seen the page.
test('a page that does not open fails the change, and the message says which', async ({ inspect }) => {
  const { status, printed, requests } = await inspect(notFound, noFaults, { SITE_URL: 'http://127.0.0.1:1' });

  expect({ status, requests }).toEqual({ status: 1, requests: 0 });
  expect(printed).toMatch(/127\.0\.0\.1:1\/\w\w\/404/);
});

// The real tokens live for ten minutes, and the inspection can take longer. Each token of GitHub counts once.
test('a look after the token has run out signs in again, with a new token of GitHub', async ({ inspect }) => {
  const { status, printed, exchanges } = await inspect(
    notFound,
    (_, answer) => answer(({ page, place }) => (page === 'it/404' && place === 0 ? { kind: 0, description: 'The title is cut off.' } : undefined)),
    {},
    { lifetime: 1 },
  );

  expect({ status, printed }).toEqual({ status: 1, printed: expect.stringMatching(failure('The title is cut off\\.')) });
  expect(exchanges).toBeGreaterThan(1);
});

// GitHub gives none to a pull request from a fork.
test('without an address for a token nothing is sent, and the notice says that nobody looked', async ({ inspect }) => {
  const { status, printed, waited } = await inspect(notFound, noFaults, {
    ACTIONS_ID_TOKEN_REQUEST_URL: undefined,
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: undefined,
  });

  expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice('[Nn]obody looked.*id-token: write')) });
  expect(printed).not.toMatch(failure());
  expect(waited, 'time since a first request').toBe(0);
});

// GitHub gives an empty text for a variable that nobody has stored.
test('without one of the four ids nothing is sent, and the notice names it', async ({ inspect }) => {
  for (const name of Object.keys(signInEnv).filter((name) => name.startsWith('ANTHROPIC_'))) {
    const { status, printed, waited } = await inspect(notFound, noFaults, { [name]: '' });

    expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice(`[Nn]obody looked.*${name}`)) });
    expect(printed).not.toMatch(failure());
    expect(waited, 'time since a first request').toBe(0);
  }
});

for (const [name, signIn, reason] of [
  ['GitHub refuses a token', { github: { status: 403, body: { message: 'Forbidden' } } }, 'GitHub.*403'],
  ['GitHub answers without a token', { github: { body: {} } }, ''],
  ['the connection to GitHub breaks', { github: 'cut the connection' }, 'GitHub'],
  // The same words for each cause.
  ['Anthropic refuses the exchange', { exchange: error(401, 'authentication_error', 'Authentication failed') }, 'Authentication failed'],
  ['the connection breaks in the exchange', { exchange: 'cut the connection' }, ''],
] satisfies [string, SignIn, string][]) {
  test(`the change is not blocked when ${name}, and the notice says that nobody looked`, async ({ inspect }) => {
    const { status, printed, requests, waited } = await inspect(notFound, noFaults, {}, signIn);

    expect({ status, printed }).toEqual({ status: 0, printed: expect.stringMatching(notice('[Nn]obody looked')) });
    expect(printed).toMatch(notice(reason));
    expect(printed).not.toMatch(failure());
    expect(requests).toBe(0);
    expect(waited, 'time since a first request').toBeGreaterThan(0);
  });
}
