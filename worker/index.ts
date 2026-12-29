import { defaultLanguage, languages, type Language } from '../src/languages';

interface Env {
  ASSETS: { fetch(url: URL): Promise<Response> };
}

const isLanguage = (code: string): code is Language =>
  (languages as readonly string[]).includes(code);

function preferredLanguage(request: Request): Language {
  return (
    (request.headers.get('Accept-Language') ?? '')
      .toLowerCase()
      .split(',')
      .map((entry) => {
        const [tag = '', weight = 'q=1'] = entry.split(';').map((part) => part.trim());
        return { code: tag.split('-')[0]!, weight: Number(weight.replace('q=', '')) };
      })
      .filter(({ weight }) => weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .map(({ code }) => code)
      .find(isLanguage) ?? defaultLanguage
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const language = preferredLanguage(request);

    if (new URL(request.url).pathname === '/') {
      return new Response(null, {
        status: 302,
        headers: { Location: `/${language}/`, 'Cache-Control': 'no-store' },
      });
    }

    // Cloudflare also sends the addresses here that have no file and no 404 page above them.
    const page = await env.ASSETS.fetch(new URL(`/${language}/404`, request.url));
    return new Response(page.body, { status: 404, headers: page.headers });
  },
};
