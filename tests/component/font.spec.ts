import { expect, test, type Page } from '@playwright/test';

const weights = [400, 500, 600];

/** Adds a line of text in each weight and gives how wide each one is. */
function addText(page: Page) {
  return page.evaluate(async (all) => {
    const lines = all.map((weight) => {
      const line = document.createElement('span');
      line.textContent = 'Aosta, Courmayeur, Gressoney';
      // Without the synthesis, a browser cannot make a bold of its own.
      line.style.cssText = `position: absolute; white-space: nowrap; font-size: 100px; font-weight: ${weight}; font-synthesis: none`;
      document.body.append(line);
      return line;
    });
    // Reading the size starts the loading of the font.
    lines.forEach((line) => line.getBoundingClientRect());
    await document.fonts.ready;
    return lines.map((line) => line.getBoundingClientRect().width);
  }, weights);
}

for (const path of ['', 'noms-et-origines/', 'credits/', '404.html']) {
  test(`/it/${path} asks no other server and brings its own font in each weight, once`, async ({ page, baseURL }) => {
    const asked: URL[] = [];
    page.on('request', (request) => asked.push(new URL(request.url())));

    await page.goto(`/it/${path}`);
    const [regular, medium, semibold] = await addText(page);
    await page.waitForLoadState('networkidle');

    const { host } = new URL(baseURL!);
    // An address such as `data:` has no host and asks nobody.
    expect(asked.filter((url) => url.host && url.host !== host).map(String)).toEqual([]);
    // These open a connection without a request that the test could see.
    const connections = await page
      .locator('link[rel~="preconnect"], link[rel~="dns-prefetch"]')
      .evaluateAll((links) => links.map((link) => (link as HTMLLinkElement).href));
    expect(connections.filter((href) => new URL(href).host !== host)).toEqual([]);

    // Astro names the system fonts that it fits to Geologica's size `Geologica-… fallback: …`.
    const loaded = await page.evaluate(() =>
      [...document.fonts]
        .filter((face) => face.status === 'loaded' && !face.family.includes('fallback:'))
        .map((face) => face.family),
    );
    expect(loaded).toEqual([expect.stringMatching(/geologica/i)]);
    expect(medium).toBeGreaterThan(regular!);
    expect(semibold).toBeGreaterThan(medium!);
    // A preload that does not fit the style sheet makes the browser load the font twice.
    expect(asked.filter(({ pathname }) => /\.(woff2?|ttf|otf)$/.test(pathname))).toHaveLength(1);
  });
}
