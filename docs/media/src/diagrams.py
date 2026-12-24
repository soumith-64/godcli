"""Draws the README's animated pictures: hero, how-it-works, your-computer,
shared-memory, architecture and security, all .svg.

GitHub shows SVG files without outside fonts or scripts, so letters become outlines and all movement is CSS.
Every picture is complete with its animation off, which is what people who ask for reduced motion get.

    pip install fonttools brotli && python3 docs/media/src/diagrams.py
"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen

ROOT = Path(__file__).resolve().parents[3]
FILES = ROOT / 'node_modules/@fontsource-variable'
BG, CARD, LINE, INK, SOFT = '#0c0c11', '#17171f', '#30303d', '#f4f3fa', '#b4b3c2'
VIOLET, SKY, INDIGO = '#8b7cf6', '#7db2ff', '#5b6bf0'
CLAUDE, CODEX, GEMINI, OK = '#ff845e', '#34d399', '#60a5fa', '#4ade80'
_fonts = {}


def font(name, weight):
    if (name, weight) not in _fonts:
        f = TTFont(FILES / f'{name}/files/{name}-latin-wght-normal.woff2')
        f.flavor = None
        _fonts[name, weight] = instantiateVariableFont(f, {'wght': weight})
    return _fonts[name, weight]


def text(x, y, words, size=28, fill=INK, weight=500, anchor='start', name='instrument-sans', extra=''):
    f = font(name, weight)
    glyphs, cmap, k = f.getGlyphSet(), f.getBestCmap(), size / f['head'].unitsPerEm
    names = [cmap[ord(c)] for c in words]
    width = sum(glyphs[n].width for n in names) * k
    x -= {'start': 0, 'middle': width / 2, 'end': width}[anchor]
    pen = SVGPathPen(glyphs, ntos=lambda v: f'{v:.1f}'.rstrip('0').rstrip('.'))
    for n in names:
        glyphs[n].draw(TransformPen(pen, (k, 0, 0, -k, x, y)))
        x += glyphs[n].width * k
    return f'<path fill="{fill}" {extra} d="{pen.getCommands()}"/>'


def rect(x, y, w, h, r=16, fill=CARD, stroke=LINE, extra=''):
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{r}" fill="{fill}" stroke="{stroke}" stroke-width="2" {extra}/>'


def group(body, cls='', at=None):
    move = f' transform="translate({at[0]} {at[1]})"' if at else ''
    return f'<g{move}>' + (f'<g class="{cls}">' if cls else '<g>') + body + '</g></g>'


def token(x, y, letters, color, size=84):
    """An agent, drawn the way the app draws it: letters and a colour, never a company logo."""
    return (f'<rect x="{x}" y="{y}" width="{size}" height="{size}" rx="{size * .28:.0f}" fill="{BG}"/>'
            f'<rect x="{x}" y="{y}" width="{size}" height="{size}" rx="{size * .28:.0f}" fill="{color}" fill-opacity=".2" stroke="{color}" stroke-opacity=".75" stroke-width="2.5"/>'
            + text(x + size / 2, y + size * .65, letters, size * .45, color, 600, 'middle'))


def logo(scale, drawn=True):
    c = ' class="draw"' if drawn else ''
    return (f'<g transform="scale({scale})" fill="none" stroke-linecap="round" stroke-width="2.3">'
            f'<path{c} pathLength="1" d="M6.2 17.4V8.3c0-2.6 3-3.7 4.6-1.7l2.4 3 2.4 3.2c1.5 1.9 2.2 3.6 2.2 3.6" stroke="{VIOLET}"/><path d="M17.8 6.6v5.2" stroke="{SKY}"/>'
            f'<circle cx="6.2" cy="18" r="2.9" fill="{VIOLET}"/><circle cx="17.8" cy="5.6" r="2.4" fill="{SKY}"/><circle cx="17.8" cy="17.6" r="2.4" fill="{INDIGO}"/></g>')


def save(name, w, h, css, body, title):
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img"><title>{title}</title>'
           f'<style>@media (prefers-reduced-motion:no-preference){{{css}}}</style>'
           f'<clipPath id="frame"><rect width="{w}" height="{h}" rx="28"/></clipPath><g clip-path="url(#frame)"><rect width="{w}" height="{h}" fill="{BG}"/>{body}</g></svg>')
    (ROOT / 'docs/media' / name).write_text(svg)
    print(name, len(svg) // 1024, 'KB')


def glow(i, color, x, y, r, cls=''):
    return (f'<radialGradient id="g{i}" gradientUnits="userSpaceOnUse" cx="{x}" cy="{y}" r="{r}"><stop stop-color="{color}" stop-opacity=".5"/><stop offset="1" stop-color="{color}" stop-opacity="0"/></radialGradient>'
            f'<rect class="{cls}" width="1200" height="800" fill="url(#g{i})"/>')


def hero():
    # Twelve seconds, four for each agent: it lights up, writes a line in the shared notebook, and the next one reads it.
    agents = [('Cl', 'Claude Code', CLAUDE, 700, 60), ('Cx', 'Codex', CODEX, 1010, 60), ('G', 'Gemini', GEMINI, 1010, 340)]
    css = ('.draw{stroke-dasharray:1;animation:draw 1.6s cubic-bezier(.6,0,.2,1) both}@keyframes draw{from{stroke-dashoffset:1}}'
           '.t{animation:turn 12s infinite}@keyframes turn{0%,30%{opacity:1}36%,94%{opacity:.35}100%{opacity:1}}'
           '.l{animation:light 12s infinite}@keyframes light{0%,28%{opacity:1}38%,92%{opacity:0}100%{opacity:1}}'
           '.b{animation-delay:-8s}.c{animation-delay:-4s}'
           '.n1,.n2,.n3{stroke-dasharray:1;animation:12s infinite both}.n1{animation-name:w1}.n2{animation-name:w2}.n3{animation-name:w3}'
           '@keyframes w1{0%,11%{stroke-dashoffset:1}20%,96%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}'
           '@keyframes w2{0%,44%{stroke-dashoffset:1}53%,96%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}'
           '@keyframes w3{0%,77%{stroke-dashoffset:1}86%,96%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}'
           '.p1,.p2,.p3{animation:12s infinite both cubic-bezier(.5,0,.3,1)}.p1{animation-name:p1}.p2{animation-name:p2}.p3{animation-name:p3}'
           '@keyframes p1{0%,3%{transform:none;opacity:0}5%{transform:none;opacity:1}12%{transform:translate(128px,140px);opacity:1}14%,100%{transform:translate(128px,140px);opacity:0}}'
           '@keyframes p2{0%,36%{transform:none;opacity:0}38%{transform:none;opacity:1}45%{transform:translate(-128px,140px);opacity:1}47%,100%{transform:translate(-128px,140px);opacity:0}}'
           '@keyframes p3{0%,69%{transform:none;opacity:0}71%{transform:none;opacity:1}78%{transform:translate(-128px,-90px);opacity:1}80%,100%{transform:translate(-128px,-90px);opacity:0}}')
    body = f'<g opacity=".95">{glow(0, INDIGO, 60, 560, 620)}{glow(1, CLAUDE, 980, 40, 620, "l")}<g style="opacity:0" class="l b">{glow(2, CODEX, 980, 40, 620)}</g><g style="opacity:0" class="l c">{glow(3, GEMINI, 980, 40, 620)}</g></g>'
    body += group(logo(6), at=(44, 50))
    body += text(68, 300, 'NeuroDesk AI', 86, INK, 650)
    body += text(72, 366, 'Your agents. Your memory.', 40, '#d6d4e6', 500) + text(72, 416, 'Your machine.', 40, '#d6d4e6', 500)
    links = 'M742 144 L870 250 M1052 144 L924 250 M1052 340 L924 300'
    body += f'<path d="{links}" stroke="#5a596b" stroke-width="2.5" stroke-dasharray="3 9" stroke-linecap="round" fill="none"/>'
    for (letters, label, color, x, y), cls in zip(agents, ('t', 't b', 't c')):
        body += f'<g class="{cls}">{token(x, y, letters, color)}' + text(x + 42, y - 16 if y < 200 else y + 122, label, 26, INK, 600, 'middle') + '</g>'
    for i, (_, _, color, x, y) in enumerate(agents, 1):
        body += f'<circle class="p{i}" cx="{x + 42}" cy="{y + (88 if y < 200 else -6)}" r="9" fill="{color}" style="opacity:0"/>'
    # The notebook every agent writes in.
    book = rect(812, 222, 170, 196, 16, '#f4f1ea', '#fffdf8') + '<path d="M842 222v196" stroke="#d9cfc0" stroke-width="2"/>'
    book += ''.join(f'<circle cx="827" cy="{y}" r="5" fill="{BG}"/>' for y in (252, 296, 340, 384))
    book += text(856, 262, 'Memory', 25, '#2a2733', 650)
    for i, (color, w) in enumerate((('#d9623f', 104), ('#0f8f6e', 84), ('#2f6fe0', 96)), 1):
        body_y = 268 + i * 34
        book += f'<path class="n{i}" pathLength="1" d="M858 {body_y}h{w}" stroke="{color}" stroke-width="9" stroke-linecap="round"/>'
    save('hero.svg', 1200, 500, css, body + book, 'NeuroDesk AI. Your agents. Your memory. Your machine.')


def how():
    css = ('.s{animation:step 10s infinite both}@keyframes step{0%,22%{opacity:1}30%,92%{opacity:.5}100%{opacity:1}}.s2{animation-delay:-7.5s}.s3{animation-delay:-5s}.s4{animation-delay:-2.5s}'
           '.d{animation:go 10s infinite both cubic-bezier(.6,0,.2,1)}@keyframes go{0%,18%{transform:none}25%,43%{transform:translateX(280px)}50%,68%{transform:translateX(560px)}75%,94%{transform:translateX(840px);opacity:1}97%{transform:translateX(840px);opacity:0}98%{transform:none;opacity:0}100%{transform:none;opacity:1}}'
           '.y{animation:press 10s infinite both;transform-origin:676px 262px}@keyframes press{0%,62%,68%,100%{transform:none}65%{transform:scale(.88)}}'
           '.g path{stroke-dasharray:1;animation:grow 10s infinite both}@keyframes grow{0%,75%{stroke-dashoffset:1}84%,100%{stroke-dashoffset:0}}')
    xs = [180, 460, 740, 1020]
    body = glow(0, INDIGO, 600, 620, 700)
    body += '<path d="M180 352H1020" stroke="#4a495a" stroke-width="3"/>' + ''.join(f'<circle cx="{x}" cy="352" r="10" fill="{BG}" stroke="#77768a" stroke-width="3"/>' for x in xs)
    body += f'<circle class="d" cx="180" cy="352" r="13" fill="{SKY}"/>'
    one = f'<path d="M80 110h200a18 18 0 0 1 18 18v100a18 18 0 0 1-18 18H180l-34 34v-34H80a18 18 0 0 1-18-18V128a18 18 0 0 1 18-18z" fill="{INDIGO}"/>' + text(180, 168, '“Add a dark', 29, '#fff', 550, 'middle') + text(180, 206, 'mode button”', 29, '#fff', 550, 'middle')
    two = token(418, 96, 'AI', SKY) + text(460, 226, '“I would like', 28, INK, 500, 'middle') + text(460, 262, 'to add 1 file”', 28, INK, 500, 'middle')
    three = rect(622, 110, 236, 180, 18, '#1b1a22', '#c99a2e') + text(740, 166, 'Go ahead?', 32, INK, 600, 'middle')
    three += f'<g class="y"><rect x="642" y="222" width="92" height="46" rx="11" fill="{OK}"/>' + text(688, 254, 'Yes', 27, '#08240f', 650, 'middle') + '</g>' + rect(748, 222, 92, 46, 11, 'none', '#77768a') + text(794, 254, 'No', 27, INK, 600, 'middle')
    four = f'<path d="M944 96h112l40 40v150a14 14 0 0 1-14 14H944a14 14 0 0 1-14-14V110a14 14 0 0 1 14-14z" transform="translate(7 0)" fill="{CARD}" stroke="#5a596b" stroke-width="2.5"/><path d="M1063 96v40h40" fill="none" stroke="#5a596b" stroke-width="2.5"/>'
    four += f'<path d="M962 156h56M962 188h96" stroke="#6d6c7e" stroke-width="9" stroke-linecap="round"/><g class="g" stroke="{OK}" stroke-width="9" stroke-linecap="round"><path pathLength="1" d="M962 220h108"/><path pathLength="1" d="M962 252h72"/></g>'
    for i, (pic, title, sub) in enumerate(((one, 'You ask', 'in normal words'), (two, 'The AI plans', 'and shows its steps'), (three, 'You decide', 'yes or no'), (four, 'It is done', 'and you can undo it'))):
        body += f'<g class="s s{i + 1}">{pic}' + text(xs[i], 414, title, 34, INK, 650, 'middle') + text(xs[i], 452, sub, 26, SOFT, 500, 'middle') + '</g>'
    body = body.replace('<g class="g"', '<g class="g" fill="none"')
    save('how-it-works.svg', 1200, 490, css, body, 'You ask, the AI plans, you decide, and it is done.')


def computer():
    css = ('.o{animation:out 7s infinite both cubic-bezier(.5,0,.4,1)}@keyframes out{0%,6%{transform:none;opacity:0}10%{transform:none;opacity:1}38%{transform:translateX(196px);opacity:1}42%,100%{transform:translateX(196px);opacity:0}}'
           '.i{animation:in 7s infinite both cubic-bezier(.5,0,.4,1)}@keyframes in{0%,50%{transform:none;opacity:0}54%{transform:none;opacity:1}84%{transform:translateX(-196px);opacity:1}88%,100%{transform:translateX(-196px);opacity:0}}')
    body = glow(0, VIOLET, 330, 120, 640)
    body += rect(50, 50, 640, 366, 26, '#121219', '#6a6880') + f'<path d="M20 416h700l-26 34a14 14 0 0 1-12 6H58a14 14 0 0 1-12-6z" fill="#2b2a36" stroke="#6a6880" stroke-width="2"/>'
    body += group(logo(1.9, False), at=(76, 74)) + text(132, 108, 'NeuroDesk AI, on your computer', 30, INK, 650)
    for i, (label, color) in enumerate((('Your files', SKY), ('Your chats', CLAUDE), ('Your memories', VIOLET), ('Your history', CODEX), ('Your settings', GEMINI), ('Keys, encrypted', OK))):
        x, y = 80 + (i % 2) * 292, 144 + (i // 2) * 84
        body += rect(x, y, 282, 68, 14) + f'<circle cx="{x + 26}" cy="{y + 34}" r="7" fill="{color}"/>' + text(x + 46, y + 43, label, 25, INK, 550)
    body += '<path d="M716 200H932M716 300H932" stroke="#5a596b" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round"/>'
    body += text(822, 144, 'Your message, and', 25, SOFT, 550, 'middle') + text(822, 176, 'files the AI reads', 25, SOFT, 550, 'middle') + text(822, 342, 'The answer', 25, SOFT, 550, 'middle')
    body += f'<circle class="o" cx="726" cy="200" r="11" fill="{SKY}"/><circle class="i" cx="922" cy="300" r="11" fill="{OK}"/>'
    body += rect(946, 150, 210, 200, 24, CARD, '#6a6880') + text(1051, 224, 'The AI', 30, INK, 650, 'middle') + text(1051, 260, 'company', 30, INK, 650, 'middle') + text(1051, 302, 'you chose', 25, SOFT, 500, 'middle')
    save('your-computer.svg', 1200, 490, css, body, 'Your work stays on your computer. Your messages and the files the AI reads go to the AI company you chose.')


def lines(x, y, rows, size, fill=INK, weight=550, anchor='start', step=1.3, **more):
    return ''.join(text(x, y + i * size * step, row, size, fill, weight, anchor, **more) for i, row in enumerate(rows))


def memory():
    # Nine seconds: a note leaves the first agent, is written in the folder, then goes out to two others.
    css = ('.a{animation:a 9s infinite both cubic-bezier(.5,0,.3,1)}@keyframes a{0%,8%{transform:none;opacity:0}11%{opacity:1;transform:none}27%{transform:translateX(150px);opacity:1}30%,100%{transform:translateX(150px);opacity:0}}'
           '.w{stroke-dasharray:1;animation:w 9s infinite both}@keyframes w{0%,30%{stroke-dashoffset:1}42%,95%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}'
           '.b{animation:b 9s infinite both cubic-bezier(.5,0,.3,1)}@keyframes b{0%,48%{transform:none;opacity:0}51%{transform:none;opacity:1}68%{transform:translate(170px,-106px);opacity:1}71%,100%{transform:translate(170px,-106px);opacity:0}}'
           '.c{animation:c 9s infinite both cubic-bezier(.5,0,.3,1)}@keyframes c{0%,52%{transform:none;opacity:0}55%{transform:none;opacity:1}72%{transform:translate(170px,106px);opacity:1}75%,100%{transform:translate(170px,106px);opacity:0}}'
           '.k{animation:k 9s infinite both}.k2{animation-delay:.35s}@keyframes k{0%,68%{opacity:.35}74%,96%{opacity:1}100%{opacity:.35}}')
    body = glow(0, CLAUDE, 60, 40, 520) + glow(1, VIOLET, 600, 640, 620) + glow(2, CODEX, 1180, 80, 520)
    body += '<path d="M338 250H446M792 214C850 214 880 158 940 140M792 286C850 286 880 342 940 360" stroke="#5a596b" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round" fill="none"/>'
    body += token(140, 78, 'Cl', CLAUDE, 96) + text(188, 212, 'Claude Code', 26, INK, 600, 'middle')
    body += f'<path d="M54 240h258a18 18 0 0 1 18 18v92a18 18 0 0 1-18 18H54a18 18 0 0 1-18-18v-92a18 18 0 0 1 18-18z" fill="#7c3623"/>' + lines(183, 294, ['“Always write amounts', 'by the handful.”'], 24.5, '#fff', 550, 'middle')
    # The folder in the project.
    body += '<path d="M456 104h120l26 30h174a16 16 0 0 1 16 16v236a16 16 0 0 1-16 16H456a16 16 0 0 1-16-16V120a16 16 0 0 1 16-16z" fill="#1c1a29" stroke="#8b7cf6" stroke-width="2.5"/>'
    body += text(464, 180, '.neurodesk', 32, INK, 600, name='jetbrains-mono')
    for i, (file, what) in enumerate((('MEMORY.md', 'what to know'), ('history/', 'past chats'), ('ARCHIVE.md', 'old notes'))):
        y = 226 + i * 58
        body += text(464, y + 8, file, 24, '#c9c1ff', 500, name='jetbrains-mono') + text(770, y + 8, what, 24, SOFT, 500, 'end')
    body += f'<path class="w" pathLength="1" d="M464 252H768" stroke="{CLAUDE}" stroke-width="6" stroke-linecap="round"/>'
    body += f'<circle class="a" cx="312" cy="250" r="11" fill="{CLAUDE}"/><circle class="b" cx="784" cy="240" r="11" fill="{VIOLET}"/><circle class="c" cx="784" cy="262" r="11" fill="{VIOLET}"/>'
    for cls, letters, label, color, y in (('k', 'Cx', 'Codex', CODEX, 92), ('k k2', 'G', 'Gemini', GEMINI, 312)):
        body += f'<g class="{cls}">' + token(956, y, letters, color, 96) + text(1070, y + 44, label, 28, INK, 650) + text(1070, y + 78, 'knows it', 25, color, 600) + '</g>'
    for x, title, rows in ((183, 'You say it once', ['Passwords and keys are', 'taken out first']), (616, 'It is saved as text', ['in your own project,', 'not in a cloud']), (1024, 'Every agent is told', ['only the notes that fit', 'the question'])):
        body += text(x, 472, title, 33, INK, 650, 'middle') + lines(x, 512, rows, 25, SOFT, 500, 'middle')
    save('shared-memory.svg', 1200, 590, css, body, 'You tell one agent something once. It is saved as text in the .neurodesk folder of your project. Every other agent is told.')


def architecture():
    css = ('.v{animation:v 5s infinite both cubic-bezier(.5,0,.4,1)}@keyframes v{0%,4%{transform:none;opacity:0}8%{transform:none;opacity:1}40%{transform:translateY(74px);opacity:1}45%,100%{transform:translateY(74px);opacity:0}}'
           '.u{animation:u 5s infinite both cubic-bezier(.5,0,.4,1)}@keyframes u{0%,52%{transform:none;opacity:0}56%{transform:none;opacity:1}90%{transform:translateY(-74px);opacity:1}95%,100%{transform:translateY(-74px);opacity:0}}'
           '.z{animation:z 6s infinite both}@keyframes z{0%,12%{stroke:#8b7cf6}20%,92%{stroke:#30303d}100%{stroke:#8b7cf6}}' + ''.join(f'.z{i}{{animation-delay:{i}s}}' for i in range(1, 6)))
    body = glow(0, INDIGO, 200, 40, 760) + glow(1, VIOLET, 1100, 780, 700)
    body += rect(60, 44, 1080, 104, 22, '#17171f', '#7db2ff') + text(96, 90, 'The window you see', 32, INK, 650) + text(96, 126, 'Chat, files, terminal, memory. Locked in a sandbox.', 25, SOFT, 500) + text(1104, 106, 'React', 26, SKY, 600, 'end')
    body += '<path d="M200 156V226M1000 156V226" stroke="#5a596b" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round"/>' + text(600, 200, 'Only calls on a fixed list get through, and each one is checked', 25, '#dcdaf0', 550, 'middle')
    body += rect(60, 234, 1080, 246, 22, '#1a1827', '#8b7cf6') + text(96, 284, 'The engine', 32, INK, 650) + text(1104, 284, 'Electron and TypeScript', 26, '#c9c1ff', 600, 'end')
    for i, (title, sub) in enumerate((('Agent manager', 'runs every turn'), ('Shared memory', 'keeps and picks notes'), ('Permission policy', 'allow, ask or block'), ('Checkpoints', 'show and undo changes'), ('Key store', 'encrypted by your system'), ('Files, Git, terminal', 'for the open project'))):
        x, y = 88 + (i % 3) * 346, 306 + (i // 3) * 82
        cls = f'z z{i}' if i else 'z'
        body += rect(x, y, 332, 72, 13, CARD, LINE, f'class="{cls}"') + text(x + 18, y + 31, title, 25, INK, 650) + text(x + 18, y + 59, sub, 22, SOFT, 500)
    columns = (('Agent programs', ['Claude Code', 'Codex, Copilot', 'Gemini CLI'], CLAUDE), ('With your key', ['Gemini, Claude', 'OpenAI, Grok', 'or local Ollama'], CODEX), ('Your project', ['your files', '.neurodesk', 'your own Git'], SKY), ('App folder', ['chats, tasks', 'settings', 'undo copies'], VIOLET))
    for i, (title, rows, color) in enumerate(columns):
        x = 60 + i * 275
        body += f'<path d="M{x + 127} 488V558" stroke="#5a596b" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round"/>'
        body += f'<circle class="v" cx="{x + 127}" cy="486" r="9" fill="{color}" style="animation-delay:{i * .6}s"/><circle class="u" cx="{x + 127}" cy="560" r="9" fill="{color}" style="animation-delay:{i * .6}s"/>'
        body += rect(x, 566, 255, 178, 20, CARD, color) + text(x + 24, 610, title, 27, INK, 650) + lines(x + 24, 648, rows, 24, SOFT, 500, step=1.32)
    body += f'<circle class="v" cx="200" cy="154" r="9" fill="{SKY}"/><circle class="u" cx="1000" cy="228" r="9" fill="{VIOLET}"/>'
    save('architecture.svg', 1200, 788, css, body, 'The window talks to the engine through checked calls. The engine runs the agents, shared memory, permissions, checkpoints, keys and files.')


def security():
    # What services/policy.ts decides on the Automatic setting, the one that asks least.
    rows = (('Read a page of your project', 'Goes ahead', OK), ('npm test', 'Goes ahead', OK), ('Open .env, where keys live', 'Asks you', '#f5b83d'), ('rm -rf, sudo, git push', 'Asks you', '#f5b83d'), ('A command on your block list', 'Refused', '#ff6b6b'))
    css = ('.m{animation:m 10s infinite both cubic-bezier(.5,0,.4,1)}@keyframes m{0%,2%{transform:none;opacity:0}4%{transform:none;opacity:1}10%{transform:translateX(120px);opacity:1}12%{transform:translateX(120px);opacity:0}13%{transform:translateX(262px);opacity:0}14%{transform:translateX(262px);opacity:1}19%{transform:translateX(352px);opacity:1}21%,100%{transform:translateX(352px);opacity:0}}'
           '.o{transform-box:fill-box;transform-origin:center;animation:o 10s infinite both}@keyframes o{0%,18%{opacity:.35;transform:scale(.94)}22%{opacity:1;transform:scale(1.08)}26%,94%{opacity:1;transform:none}100%{opacity:.35;transform:scale(.94)}}'
           '.s{animation:s 2s infinite both}@keyframes s{0%,100%{stroke-opacity:1}50%{stroke-opacity:.45}}')
    body = glow(0, INDIGO, 640, 0, 700) + glow(1, CODEX, 1150, 640, 420)
    body += text(60, 78, 'An agent wants to', 32, INK, 650) + text(684, 78, 'NeuroDesk checks', 32, INK, 650, 'middle') + text(1016, 78, 'What happens', 32, INK, 650, 'middle')
    body += '<path class="s" d="M684 112l104 40v170c0 98-52 158-104 190-52-32-104-92-104-190V152z" fill="#1c1a29" stroke="#8b7cf6" stroke-width="4"/>'
    body += lines(684, 250, ['Is it inside', 'the project?', 'Is it risky?', 'Your rules?'], 25, '#dcdaf0', 550, 'middle', 1.5)
    for i, (label, verdict, color) in enumerate(rows):
        y = 116 + i * 82
        mono = label[0].islower()
        body += rect(60, y, 420, 62, 14) + text(84, y + 40, label, 24 if mono else 25, INK, 550 if not mono else 500, name='jetbrains-mono' if mono else 'instrument-sans')
        body += f'<path d="M492 {y + 31}H568M800 {y + 31}H892" stroke="#5a596b" stroke-width="3" stroke-dasharray="3 10" stroke-linecap="round"/>'
        body += f'<circle class="m" cx="494" cy="{y + 31}" r="10" fill="{color}" style="animation-delay:{i * 1.2}s"/>'
        body += f'<g class="o" style="animation-delay:{i * 1.2}s">' + f'<rect x="904" y="{y + 2}" width="224" height="58" rx="29" fill="{color}" fill-opacity=".18" stroke="{color}" stroke-width="2.5"/>' + text(1016, y + 40, verdict, 27, color, 650, 'middle') + '</g>'
    save('security.svg', 1200, 556, css, body, 'On the Automatic setting, ordinary reading and tests go ahead, risky steps ask you, and commands you block are refused.')


hero()
how()
computer()
memory()
architecture()
security()
