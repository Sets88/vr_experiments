// Лишняя работа с памятью на пути отрисовки в шлем. Мобильная видеокарта рисует плитками во встроенной памяти,
// и дорого стоит то, что из неё выгружается в общую. Картинка от этого не меняется.
//   xrtrim=0   (параметр адреса) всё оставить как делает three
//
// 1. После кадра глубина (и сэмплы сглаживания, уже сведённые в текстуру шлема) никому не нужны, но драйвер об этом
//    не знает и выгружает их. three говорит ему об этом (invalidateFramebuffer) только в браузере Quest
//    и только со сглаживанием — см. updateMultisampleRenderTarget. Здесь это делается всегда.
//    Если шлем сам читает глубину (ignoreDepthValues === false), она не трогается.
// 2. Слой создаётся с clearOnAccess: false (см. startSession в xrdiag.js): иначе Chromium каждый кадр отдельным
//    проходом очищает и свою глубину, которой никто не пользуется. three всё равно начинает кадр с очистки.

export function createXrTrim({ renderer, on }) {
  const gl = renderer.getContext();
  const list = [];
  return {
    // сразу после renderer.render: нужный буфер ещё привязан
    after() {
      if (!on) return;
      const rt = renderer.getRenderTarget();
      if (!rt?.isXRRenderTarget) return;
      const p = renderer.properties.get(rt);
      if (p.__webglFramebuffer === undefined || p.__useDefaultFramebuffer !== undefined) return;   // XRWebGLLayer: там это делает браузер
      list.length = 0;
      if (p.__webglMultisampledFramebuffer) list.push(gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT);  // свои буферы three, уже сведены
      else if (!rt.resolveDepthBuffer) list.push(gl.DEPTH_ATTACHMENT);
      if (list.length) gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER, list);
    },
  };
}
