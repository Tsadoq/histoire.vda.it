/**
 * Lets a context come back that the browser took away, and gives it up while the visitor is on another page, because the
 * browser may keep this one for the way back.
 */
export function keepContext(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext) {
  /** Set while the context is given up here; one that the browser took comes back without a call. */
  let extension: WEBGL_lose_context | null = null;
  let isAway = false;

  const follow = () => {
    if (isAway && !gl.isContextLost()) {
      extension = gl.getExtension('WEBGL_lose_context');
      extension?.loseContext();
    } else if (!isAway && gl.isContextLost()) extension?.restoreContext();
  };

  canvas.addEventListener('webglcontextlost', (event) => {
    // Without this the browser never gives the context back.
    event.preventDefault();
    // It can be asked for only after this event, which may come when the visitor is already back.
    setTimeout(follow);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    extension = null;
    follow();
  });
  for (const type of ['pagehide', 'pageshow']) {
    addEventListener(type, () => {
      isAway = type === 'pagehide';
      follow();
    });
  }
}
