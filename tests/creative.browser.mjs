// Render only the stage and creative panel against a deterministic local fixture.
import { chromium } from 'playwright'
import { existsSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  ...(existsSync('/Applications/Google Chrome.app') ? { channel: 'chrome' } : {}),
})
const errors = []
try {
  const p = await browser.newPage({
    viewport: { width: 1360, height: 760 },
    reducedMotion: 'reduce',
  })
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(5000)
  await p.goto('http://127.0.0.1:' + (Number(process.env.STAGE_TEST_WEB) || 4310) + '/')
  await p.evaluate(async () => {
    const deps = performance.getEntriesByType('resource').map((q) => q.name)
    const React = (await import(deps.find((q) => q.includes('/deps/react.js?')))).default
    const { createRoot } = (
      await import(deps.find((q) => q.includes('/deps/react-dom_client.js?')))
    ).default
    const { CreativePanel } = await import('/src/CreativePanel.tsx')
    const { Stage } = await import('/src/StudioStage.tsx')
    const { TherapistWorkspace } = await import('/src/TherapistWorkspace.tsx')
    const el = document.createElement('div')
    document.body.replaceChildren(el)
    el.style.cssText =
      'display:grid;grid-template-columns:300px minmax(0,1fr);gap:12px;padding:12px;direction:rtl;height:700px;max-width:100vw;background:#eee7f5'
    const root = createRoot(el)
    const room = (window.mockRoom = {
      selfId: '0',
      isHost: true,
      status: 'active',
      roomId: 'test',
      started: true,
      scene: 'studio',
      seeded: true,
      people: ['ליה', 'שחר', 'נחל', 'יעל', 'רון', 'דניאל', 'תמר', 'גל', 'רות', 'נועה'].map(
        (name, i) => ({
          id: String(i),
          name,
          stage: false,
          size: 1,
          isHost: i === 0,
          simulated: true,
          online: true,
          role: '',
        }),
      ),
      director: {
        permissions: { move: true, props: true, draw: true, background: true, warmup: true },
        positions: {},
        overrides: {},
        turn: '',
        poses: {},
        stageOpen: false,
        cast: [],
        roleInvites: [],
        leadDirecting: false,
        artConsent: [],
        moveConsent: ['2'],
        hands: [],
        expressions: {},
        passTargets: [],
        chairRequest: null,
        pausedBy: [],
        objectLook: { shape: 'auto', size: 1, color: '#8b70c8' },
        props: [],
        drawings: [],
        chair: { visible: false, name: 'דמות', x: 50, y: 50 },
        phase: 'open',
        object: '',
        question: '',
        instruction: '',
        movement: 'free',
      },
    })
    window.ops = []
    window.fullRoom = (count, mode) => {
      el.style.cssText = ''
      const castSize =
        mode === 'pair' ? Math.min(count - 1, 2) : mode === 'crowd' ? Math.max(0, count - 1) : 0
      const cast = room.people.slice(1, castSize + 1).map(({ id }) => ({ id, role: 'דמות בסיפור' }))
      const snapshot = {
        ...room,
        isHost: true,
        selfId: '0',
        waiting: [],
        mode: 'group',
        people: room.people
          .slice(0, count)
          .map((q, i) => ({ ...q, size: 1.5, stage: i > 0 && i <= castSize })),
        director: {
          ...room.director,
          title: 'מפגש משותף',
          primaryId: '0',
          cast,
          lead: cast[0]?.id || '',
          turn: '',
          double: null,
          leadDirecting: false,
          poses: {},
          positions: {},
          props: [],
          drawings: [],
          chair: { visible: false },
          phase: mode === 'circle' ? 'open' : 'stage',
          stageOpen: mode !== 'circle',
          permissions: {},
          original: {},
          roleInvites: [],
        },
      }
      root.render(
        React.createElement(TherapistWorkspace, {
          key: 'viewport-' + innerWidth,
          s: { online: true, command: async () => true },
          r: snapshot,
        }),
      )
    }
    window.show = (section = 'props', count = 7) => {
      const render = (props = {}) => {
        const snapshot = { ...room, people: room.people.slice(0, count), ...props }
        root.render(
          React.createElement(
            React.Fragment,
            null,
            React.createElement(
              'div',
              { style: { overflowY: 'auto', padding: '12px', background: '#f9f1ff' } },
              React.createElement(CreativePanel, { section, room: snapshot, send }),
            ),
            React.createElement(Stage, {
              room: snapshot,
              people: snapshot.people,
              scene: snapshot.scene,
              video: () => null,
              onChooseRecipient: (id) => {
                window.chosen = id
                render()
              },
              recipientId: window.chosen,
              send,
            }),
          ),
        )
      }
      async function send(c) {
        window.ops.push(c)
        const d = room.director
        if (c.op === 'scene') room.scene = c.value
        if (c.action === 'chair') Object.assign(d.chair, c)
        if (c.action === 'prop')
          d.props = [
            ...d.props,
            {
              id: 'prop-' + window.ops.length,
              owner: '0',
              target: '',
              x: 50,
              y: 50,
              rotation: 0,
              scale: 1,
              ...c,
            },
          ]
        if (c.action === 'editProp')
          d.props = d.props.map((q) => (q.id === c.id ? { ...q, ...c } : q))
        if (c.action === 'removeProp') d.props = d.props.filter((q) => q.id !== c.id)
        if (c.action === 'clearProps') d.props = []
        if (c.action === 'drawing') d.drawings = [{ target: c.target, strokes: c.strokes }]
        if (c.action === 'position') d.positions[c.id] = [c.x, c.y]
        render()
        return true
      }
      render()
    }
    window.show()
  })
  const count = async (n) => {
    await p.waitForFunction((n) => document.querySelectorAll('.actor').length === n, n)
  }
  const set = async (state, section = 'props', n = 7) => {
    await p.evaluate(
      ({ state, section, n }) => {
        Object.assign(window.mockRoom.director, state)
        window.show(section, n)
      },
      { state, section, n },
    )
    await count(n)
    await p.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        ),
    )
  }
  const validate = async () => {
    const bad = await p.evaluate(() => {
      const frame = document.querySelector('.theater').getBoundingClientRect()
      const actors = [...document.querySelectorAll('.actor')].map((el) => ({
        id: el.dataset.id,
        rect: el.getBoundingClientRect(),
      }))
      return actors
        .filter(
          ({ rect: a, id }) =>
            a.top < frame.top - 1 ||
            a.left < frame.left - 1 ||
            a.bottom > frame.bottom + 1 ||
            a.right > frame.right + 1 ||
            actors.some(
              ({ rect: b, id: other }) =>
                other !== id &&
                Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 &&
                Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1,
            ),
        )
        .map((a) => a.id)
    })
    assert.deepEqual(bad, [])
  }
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const capture = async (name) => {
    mkdirSync('test-results/creative', { recursive: true })
    await p.screenshot({ path: 'test-results/creative/' + name + '.png', animations: 'disabled' })
  }
  await count(7)
  await validate()
  await capture('circle')
  assert.equal(await p.locator('.actor .body').count(), 0)
  await set({ centerId: '1', phase: 'checkin', question: 'איך הגעתי היום?' })
  assert.equal(await p.locator('.actor .body').count(), 0)
  await validate()
  await set({ phase: 'warmup', warmup: 'theatre', instruction: 'נדמיין שאנחנו הולכים על ענן' })
  assert.equal(await p.locator('.actor .body').count(), 0)
  await p.getByText('נדמיין שאנחנו הולכים על ענן').waitFor()
  await set({ warmup: 'motion', instruction: '', poses: {} }, 'props', 10)
  assert.equal(await p.locator('.actor.seated .body.pose-neutral').count(), 10)
  await validate()
  await set({ centerId: '', turn: '0', poses: { 0: 'handsUp', 1: 'wave' } }, 'props', 10)
  assert.equal(await p.locator('.actor.seated.facilitator[data-turn] .body.pose-handsUp').count(), 1)
  assert.equal(await p.locator('.actor.seated .body.pose-wave').count(), 1)
  assert.equal(await p.locator('.actor.seated .body').count(), 10)
  await validate()
  await set({ warmup: 'object', object: 'פרח', turn: '2' }, 'props', 10)
  assert.equal(await p.locator('.actor .body').count(), 0)
  await p.locator('.passing-item').getByText('פרח').waitFor()
  const objectArts = new Set()
  for (const object of ['כוכב', 'נוצה', 'מתנה', 'פרח', 'בועה', 'חפץ דמיוני']) {
    await set({ object }, 'props', 10)
    objectArts.add(await p.locator('.passing-item svg').innerHTML())
  }
  assert.equal(objectArts.size, 6)
  await p.evaluate(() => {
    window.mockRoom.isHost = false
    window.mockRoom.selfId = '2'
  })
  await set({
    pass: 'free',
    passTargets: ['0', '1'],
    hands: ['2'],
    expressions: { 2: '#a871ce' },
    expressionEnabled: true,
    permissions: { warmup: true },
    objectLook: { shape: 'heart', color: '#aa1144', size: 1.25 },
  })
  assert.equal(await p.locator('.actor[data-self] .self-suffix').textContent(), '(אני)')
  assert.equal(await p.locator('.actor[data-self] .raised-hand').count(), 1)
  assert.equal(await p.locator('.actor[data-self] .experience-dot').count(), 1)
  assert.equal(await p.locator('.passing-item svg').getAttribute('fill'), '#aa1144')
  assert.equal(await p.locator('.passing-item svg').getAttribute('data-kind'), 'heart')
  assert.equal(await p.locator('.pass-target').count(), 2)
  await btn('בחירה למסירה אל שחר').click()
  await p.locator('.pass-target[aria-pressed="true"]').waitFor()
  assert.equal(await p.evaluate(() => window.chosen), '1')
  await btn('בחירה למסירה אל ליה').press('Enter')
  assert.equal(await p.evaluate(() => window.chosen), '0')
  await set({ warmupPaused: true })
  assert.equal(await p.locator('.pass-target').count(), 0)
  await p.evaluate(() => {
    window.mockRoom.isHost = true
    window.mockRoom.selfId = '0'
  })
  await set({
    warmupPaused: false,
    passTargets: [],
    hands: [],
    expressions: {},
    permissions: { move: true, props: true, draw: true, background: true },
  })
  await set({ turn: '', warmup: '', poses: {} })
  await set({ centerId: '', stageOpen: true, phase: 'stage' }, 'props', 10)
  await validate()
  assert.equal(await p.locator('.performing .seated').count(), 10)
  await set({
    cast: [
      { id: '1', role: 'מורה' },
      { id: '2', role: 'תלמידה' },
    ],
    lead: '1',
    poses: { 1: 'handsUp', 2: 'wave' },
  })
  await p.locator('.actor.onstage .body').first().waitFor()
  await validate()
  await capture('stage')

  // Compare SVG joints in screen coordinates, including the transforms of each limb.
  const joints = () => p.locator('.actor[data-id="1"]').evaluate((actor) => {
    const point = (selector, x, y) => {
      const matrix = actor.querySelector(selector).getScreenCTM()
      const pt = new DOMPoint(x, y).matrixTransform(matrix)
      return [pt.x, pt.y]
    }
    const face = actor.querySelector('.face').getBoundingClientRect()
    return {
      hip: point('.upper', 62, 62),
      leg: point('.leg-left', 62, 62),
      foot: point('.leg-right', 102, 119),
      neck: point('.upper', 62, 0),
      chin: [face.left + face.width / 2, face.bottom],
      width: face.width,
    }
  })
  const standing = await joints()
  await set({ poses: { 1: 'bow' } })
  await capture('bow')
  const bow = await joints()
  assert.deepEqual(bow.foot, standing.foot)
  assert.ok(Math.hypot(bow.hip[0] - bow.leg[0], bow.hip[1] - bow.leg[1]) < 1, 'bow pivots at hips')
  assert.ok(Math.abs(bow.chin[0] - bow.neck[0]) < 1 && Math.abs(bow.chin[1] - bow.neck[1]) < 5)
  assert.ok(bow.chin[1] > standing.chin[1] + 0.1 * standing.width, 'head lowers with torso')
  assert.equal(bow.width, standing.width)
  await set({ poses: { 1: 'handsUp', 2: 'wave' } })
  assert.deepEqual(await joints(), standing)
  assert.equal(await p.locator('.actor .body').count(), 2)
  await set(
    { double: { id: '3', target: '1', approved: true, accepted: true, body: true } },
    'props',
    10,
  )
  assert.equal(await p.locator('.actor .body').count(), 3)
  await validate()
  const lead = p.locator('.actor[data-id="1"]')
  const head = await lead.locator('.face').boundingBox()
  const body = await lead.locator('.actor-body').boundingBox()
  await p.evaluate(() => {
    window.mockRoom.people[1].size = 1.5
    window.show('props', 10)
  })
  await p.waitForFunction(
    (h) => document.querySelector('.lead-player .actor-body').clientHeight > h * 1.4,
    body.height,
  )
  assert.equal((await lead.locator('.face').boundingBox()).width, head.width)
  await validate()
  await lead.press('ArrowLeft')
  await p.waitForFunction(() => window.ops.some((c) => c.action === 'position' && c.id === '1'))
  const before = await lead.locator('.face').boundingBox()
  await p.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await p.mouse.down()
  await p.mouse.move(before.x + before.width / 2 + 40, before.y + before.height / 2 + 10, {
    steps: 6,
  })
  await p.mouse.up()
  await p.waitForFunction(
    () => window.ops.filter((c) => c.action === 'position' && c.id === '1').length === 2,
  )
  await validate()
  await p.evaluate(() => {
    window.mockRoom.people[1].size = 1
  })
  await set(
    {
      positions: {},
      double: { id: '3', target: '1', approved: true, accepted: true, body: false },
    },
    'props',
    10,
  )
  assert.equal(await p.locator('.actor.double-player').count(), 1)
  assert.equal(await p.locator('.actor.double-player .body').count(), 0)
  await set(
    { double: { id: '3', target: '1', approved: true, accepted: true, body: true } },
    'props',
    10,
  )
  await btn('כתר').click()
  await p.getByLabel('יעד האביזר').selectOption('1')
  await btn('הצמדה לגוף').click()
  await p.locator('.attached-prop').waitFor()
  const crownBox = await p.locator('.attached-prop').boundingBox()
  const cx = crownBox.x + crownBox.width / 2, cy = crownBox.y + crownBox.height / 2
  await p.mouse.move(cx, cy)
  await p.mouse.down()
  await p.mouse.move(cx + 12, cy + 10, { steps: 4 })
  await p.mouse.up()
  await p.waitForFunction(() => window.ops.some(c => c.action === 'editProp' && c.x !== undefined))
  await set({}, 'drawing')
  const pad = p.getByLabel('משטח יצירה'),
    box = await pad.boundingBox()
  assert.ok(box)
  await p.mouse.move(box.x + 10, box.y + 10)
  await p.mouse.down()
  await p.mouse.move(box.x + 120, box.y + 110, { steps: 12 })
  await p.mouse.up()
  await btn('ביטול פעולה').click()
  await btn('ביצוע מחדש').click()
  await btn('החלה על הבמה').click()
  await p.waitForFunction(() =>
    window.ops.some((c) => c.action === 'drawing' && c.strokes.length === 1),
  )
  await btn('מלבן').click()
  await pad.focus()
  await pad.press('Space')
  await pad.press('ArrowRight')
  await pad.press('ArrowDown')
  await pad.press('Space')
  await btn('החלה על הבמה').click()
  await p.waitForFunction(() =>
    window.ops.some((c) => c.action === 'drawing' && c.strokes[1]?.tool === 'rect'),
  )
  await set({}, 'chair')
  await p.getByLabel('מי עובד מול הכיסא?').selectOption('2')
  await btn('הוספת כיסא').click()
  await p.locator('.physical-chair').waitFor()
  assert.equal(await p.evaluate(() => window.mockRoom.director.chair.actor), '2')
  await set({}, 'background')
  await btn('כיתה').click()
  assert.equal(await btn('החלת הרקע').count(), 0)
  await p.locator('.backdrop.classroom').waitFor()
  assert.match(
    await p.locator('.creation-preview').evaluate((el) => getComputedStyle(el).backgroundImage),
    /classroom/,
  )
  await capture('decorated')
  await p.evaluate(() => {
    window.mockRoom.isHost = false
    window.mockRoom.selfId = '2'
  })
  await set({ permissions: { background: true, draw: false } }, 'background')
  assert.equal(await btn('יצירת רקע').count(), 0)
  await set({ permissions: { background: false, draw: true } }, 'background')
  assert.equal(await btn('יצירת רקע').count(), 0)
  await set({ permissions: { background: true, draw: true } }, 'background')
  await btn('יצירת רקע').click()
  const backdrop = p.locator('.scene-inset .direct-stage-pad')
  await backdrop.waitFor()
  await backdrop.click()
  const beforePublish = await p.evaluate(() => window.ops.length)
  await btn('ביטול').click()
  assert.equal(await p.evaluate(() => window.ops.length), beforePublish)
  await btn('יצירת רקע').click()
  await backdrop.click()
  await btn('התפאורה מוכנה').click()
  await p.waitForFunction(() => window.ops.at(-1).action === 'drawing' && !window.ops.at(-1).target)
  await p.evaluate(() => {
    window.mockRoom.selfId = '4'
  })
  await set({}, 'background')
  assert.equal(await btn('כיתה').count(), 0)
  await btn('יצירת רקע').click()
  await backdrop.waitFor()
  await set({ permissions: { background: true, draw: false } }, 'background')
  assert.equal(await p.getByLabel('משטח יצירה').count(), 0)
  // A protagonist can only direct another actor while the therapist allows it.
  await p.evaluate(() => {
    window.mockRoom.selfId = '1'
  })
  const grants = { role: true, move: true, draw: true, props: true }
  await set({ permissions: grants, movement: 'guided', leadDirecting: false, props: [] })
  const helper = p.locator('.actor[data-id="2"]')
  const opt = () => p.locator('.creative-panel select option[value="2"]')
  assert.equal(await helper.getAttribute('tabindex'), null)
  const verifyResponsive = async () => {
    const failures = []
    for (const [width, height] of [
      [1366, 768],
      [1024, 700],
      [820, 655],
      [390, 844],
      [320, 570],
      [740, 390],
    ]) {
      await p.setViewportSize({ width, height })
      const problems = await p.evaluate(async () => {
        const issues = []
        const next = () =>
          new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
        for (const mode of ['circle', 'empty', 'pair', 'crowd']) {
          for (let count = 1; count <= 10; count++) {
            window.fullRoom(count, mode)
            await next()
            const frame = document.querySelector('.dt-scene')?.getBoundingClientRect()
            const faces = [...document.querySelectorAll('.studio-person .face')]
            const labels = [...document.querySelectorAll('.studio-person .actor-name')]
            if (!frame || faces.length !== count || labels.length !== count)
              throw Error('Unexpected roster')
            const others = [...document.querySelectorAll('.dt-step,.dt-reveal,.dt-dock')]
            const all = [...faces, ...labels, ...others]
            const rects = all.map((el) => el.getBoundingClientRect())
            for (let i = 0; i < 2 * count; i++) {
              const a = rects[i]
              if (
                a.left < frame.left - 1 ||
                a.top < frame.top - 1 ||
                a.right > frame.right + 1 ||
                a.bottom > frame.bottom + 1
              )
                issues.push([innerWidth, mode, count, i, 'overflow'])
              for (let j = i + 1; j < all.length; j++) {
                if (j === i + count && i < count) continue
                const b = rects[j]
                if (
                  Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1 &&
                  Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1
                )
                  issues.push([innerWidth, mode, count, i, all[j].className])
              }
            }
          }
        }
        return issues
      })
      failures.push(...problems)
    }
    assert.deepEqual(failures.slice(0, 12), [])
  }
  assert.equal(await opt().count(), 0)
  await set({ leadDirecting: true })
  assert.equal(await helper.getAttribute('tabindex'), '0')
  assert.equal(await opt().count(), 0)
  await set({ artConsent: ['2'] })
  assert.equal(await opt().count(), 1)
  await p.getByLabel('יעד האביזר').selectOption('2')
  await btn('הצמדה לגוף').click()
  await helper.locator('.attached-prop').waitFor()
  await set({}, 'drawing')
  assert.equal(await opt().count(), 1)
  await p.getByLabel('אזור הציור').selectOption('2')
  await btn('החלה על הדמות').click()
  await p.waitForFunction(() => window.ops.some((c) => c.action === 'drawing' && c.target === '2'))
  await set({ artConsent: [], movement: 'locked' }, 'drawing')
  assert.equal(await opt().count(), 0)
  assert.equal(await helper.getAttribute('tabindex'), null)
  await verifyResponsive()
  assert.deepEqual(errors, [])
  console.log(
    'PASS stage circle, empty stage, bodies, double, attached prop, drawing history, chair and scene',
  )
} finally {
  await browser.close()
}
