"""Shared Chromium setup for the WebGL game checks."""

import os


def launch_browser(pw):
    # On Windows the headless shell otherwise renders the game on the CPU.
    if os.getenv('SKYSTRIKE_SOFTWARE_GL') == '1':
        args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']
    elif os.name == 'nt':
        args = ['--enable-gpu', '--use-angle=d3d11']
    else:
        args = ['--enable-gpu']
    return pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'), args=args)


def report_renderer(game):
    # Inspect the actual game canvas. Browser flags alone cannot guarantee
    # which graphics device the operating system and browser will select.
    renderer = game.locator('#view').evaluate("""canvas => {
        const gl = canvas.getContext('webgl2')
        if (!gl || gl.isContextLost()) throw new Error('WebGL 2 context unavailable')
        const info = gl.getExtension('WEBGL_debug_renderer_info')
        return gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)
    }""")
    print('WebGL 2 renderer', renderer, flush=True)
    return renderer
