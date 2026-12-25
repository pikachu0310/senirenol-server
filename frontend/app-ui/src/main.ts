import './style.css'
import {
  type Chart, type Ranked, type Seen, type Song, type Standing,
  chartLabeler, condense, publicTag, rankEntries, standingOf, updateSeen,
} from './rank.ts'

const API = '/api/v1'
const ME_KEY = 'senirenol.me'
const SEEN_KEY = 'senirenol.seen'
const DAY = 24 * 60 * 60 * 1000
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

type ChartView = Chart & { song: string; difficulty: string; ranked: Ranked[] }
type Player = { id: string; name: string; tag: string; records: number; best: number }

let charts: ChartView[] = []
let players = new Map<string, Player>()
let stats: { id: string; plays: number; name?: string } | null = null
let state: 'loading' | 'error' | 'ready' = 'loading'
let loadedAt = 0
let query = ''
let songFilter = ''
let tab: 'mine' | 'all' = 'mine'
let expanded = ''
let changingMe = false

// ---- 保存 (使えない環境では、その場かぎりで動く) ----

const memory = new Map<string, string>()
function load(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return memory.get(key) ?? null
  }
}
function save(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    if (value === null) memory.delete(key)
    else memory.set(key, value)
  }
}
const me = () => load(ME_KEY)

type SeenStore = { user: string; charts: Seen }
function loadSeen(user: string): Seen | null {
  try {
    const s: SeenStore = JSON.parse(load(SEEN_KEY) ?? 'null')
    return s?.user === user ? s.charts : null
  } catch {
    return null
  }
}

// ---- URL ( #p=見ている人 &c=譜面 ) ----

const params = () => new URLSearchParams(location.hash.slice(1))
function link(p: string | null, c: string | null): string {
  const q = new URLSearchParams()
  if (p) q.set('p', p)
  if (c) q.set('c', c)
  return `#${q}`
}

/** ゲームから #user=<user_id> で開かれたら自分として覚え、URLからは消す */
function takeUserFromUrl() {
  const q = params()
  const id = q.get('user')
  if (id === null) return
  if (UUID.test(id)) save(ME_KEY, id.toLowerCase())
  history.replaceState(null, '', location.pathname + link(null, q.get('c')))
}

// ---- 部品 ----

type Child = Node | string | null | false | undefined
function h(tag: string, attrs: Record<string, unknown> = {}, ...children: Child[]): HTMLElement {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v === null || v === undefined) continue
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of children) if (c) el.append(c)
  return el
}
const num = (n: number) => n.toLocaleString('ja-JP')
const nameOf = (name: string) => h('bdi', { class: 'name' }, /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : '(名前なし)')
const chartName = (c: ChartView) => (c.difficulty ? `${c.song} [${c.difficulty}]` : c.song)
const chartTitle = (c: ChartView) => [
  h('span', { class: 'song' }, c.song),
  c.difficulty && h('span', { class: 'diff' }, c.difficulty),
]

let toastTimer = 0
function toast(text: string) {
  const el = document.querySelector<HTMLElement>('#toast')!
  el.textContent = text
  el.classList.add('show')
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2500)
}

async function share(text: string, hash: string) {
  const url = location.origin + location.pathname + hash
  // スマホでは共有メニュー、PCではコピー
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ text, url })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n${url}`)
    toast('コピーしました。友だちに貼って送れます')
  } catch {
    window.prompt('コピーして使ってください', `${text} ${url}`)
  }
}

// ---- 自分を探す ----

function finder(): HTMLElement {
  const results = h('ul', { class: 'results' })
  const update = () => {
    const key = query.trim().normalize('NFKC').toLowerCase()
    if (!key) return results.replaceChildren()
    const hit = [...players.values()]
      .filter((p) => p.name.normalize('NFKC').toLowerCase().includes(key))
      .sort((a, b) => a.name.length - b.name.length || a.best - b.best)
    results.replaceChildren(
      ...hit.slice(0, 8).map((p) =>
        h('li', {},
          h('button', { type: 'button', class: 'result', onclick: () => chooseMe(p.id) },
            nameOf(p.name),
            h('small', {}, `${p.records}譜面に記録・最高 ${p.best}位`),
          ))),
      ...(hit.length > 8 ? [h('li', { class: 'hint' }, `ほか ${hit.length - 8}人。続けて入力すると絞れます`)] : []),
      ...(hit.length === 0
        ? [h('li', { class: 'hint' }, '見つかりません。ゲーム内の名前と、スコアが送信されているかを確かめてください')]
        : []),
    )
  }
  const input = h('input', {
    id: 'finder', type: 'search', placeholder: '例: Player-ABC123', autocomplete: 'off', value: query,
    oninput: (e: Event) => {
      query = (e.target as HTMLInputElement).value
      update()
    },
  })
  update()
  return h('section', { class: 'card finder' },
    h('label', { for: 'finder' }, '自分の名前を探す'),
    h('p', { class: 'hint' }, 'ゲーム内のプレイヤー名です。選ぶと次から自動で開きます。'),
    input, results,
    changingMe && h('button', { type: 'button', class: 'quiet', onclick: () => { changingMe = false; render() } }, 'やめる'),
  )
}

function openFinder() {
  const q = params()
  if (q.has('c')) {
    // スマホでは探す欄が一覧の側にあるので、そちらへ移る
    history.pushState(null, '', location.pathname + link(q.get('p'), null))
    wasPicked = false
    window.scrollTo(0, 0)
  }
  changingMe = true
  render()
  document.querySelector<HTMLElement>('#finder')?.focus()
}

function chooseMe(id: string) {
  save(ME_KEY, id)
  query = ''
  changingMe = false
  tab = 'mine'
  if (params().has('p')) history.replaceState(null, '', location.pathname + link(null, params().get('c')))
  remember()
  render()
  void loadStats()
  window.scrollTo(0, 0)
}

// ---- 記録のまとめ ----

type Record_ = { chart: ChartView; s: Standing }
const recordsOf = (id: string): Record_[] =>
  charts.flatMap((chart) => {
    const s = standingOf(chart.ranked, id)
    return s ? [{ chart, s }] : []
  })

function summary(id: string, isMe: boolean, records: Record_[], p: string | null): HTMLElement {
  const player = players.get(id)
  const firsts = records.filter((r) => r.s.rank === 1).length
  const best = Math.min(...records.map((r) => r.s.rank))
  const figure = (label: string, value: string) => h('div', {}, h('dt', {}, label), h('dd', {}, value))
  const name = player?.name ?? (stats?.id === id ? stats.name : undefined) ?? 'あなた'
  const text = `Senirenol Bloom ${name} の記録: ${records.length}譜面${firsts ? `、1位が${firsts}つ` : `、最高${best}位`}`
  return h('section', { class: 'card me' },
    h('div', { class: 'me-head' },
      h('h2', {}, nameOf(name), !isMe && h('small', {}, ' さんの記録')),
      h('div', { class: 'actions' },
        records.length > 0 && h('button', { type: 'button', onclick: () => share(text, link(publicTag(id), null)) }, '記録を共有'),
        isMe
          ? h('button', { type: 'button', class: 'quiet', onclick: openFinder }, '別の人にする')
          : me()
            ? h('a', { class: 'button', href: link(null, params().get('c')) }, '自分の記録へ')
            : h('button', { type: 'button', onclick: openFinder }, '自分を探す'),
        !isMe && !me() && h('button', { type: 'button', class: 'quiet', onclick: () => chooseMe(id) }, 'これは自分'),
      )),
    records.length > 0
      ? h('dl', { class: 'figures' },
          figure('最高順位', `${best}位`),
          figure('1位の譜面', num(firsts)),
          figure('記録した譜面', `${records.length} / ${charts.length}`),
          stats?.id === id && figure('プレイ回数', num(stats.plays)))
      : h('p', {}, 'まだ記録がありません。1回遊んでスコアを送ると、ここに順位が出ます。'),
    isMe && changes(p),
    records.length > 0 && targets(records, isMe, p),
  )
}

/** 前にこのページを見たときから変わった順位 */
function changes(p: string | null): HTMLElement | null {
  const seen = loadSeen(me()!)
  if (!seen) return null
  const moved = charts
    .flatMap((chart) => {
      const s = seen[chart.beatmap_id]
      return s?.at && Date.now() - s.at < DAY ? [{ chart, ...s, at: s.at }] : []
    })
    .sort((a, b) => b.at - a.at || b.score - (b.from?.score ?? 0) - (a.score - (a.from?.score ?? 0)))
  if (!moved.length) return null
  return h('div', { class: 'block' },
    h('h3', {}, '前に見たときからの変化'),
    h('ul', { class: 'rows' }, ...moved.slice(0, 3).map(({ chart, score, rank, from }) => {
      const gained = from ? score - from.score : 0
      const what = !from
        ? `初めての記録で ${rank}位`
        : from.rank === rank ? `${rank}位のまま` : `${from.rank}位 → ${rank}位`
      return h('li', {}, h('a', { class: 'row', href: link(p, chart.beatmap_id) },
        h('span', { class: 'title' }, ...chartTitle(chart)),
        h('span', { class: 'right' },
          h('b', { class: from && rank > from.rank ? 'down' : 'up' }, what),
          h('small', {}, gained > 0 ? `自己ベスト +${num(gained)}点` : from && rank > from.rank ? '抜かれました' : `${num(score)}点`))))
    })))
}

/** 点差の小さい順に、次に抜けそうな所 */
function targets(records: Record_[], isMe: boolean, p: string | null): HTMLElement {
  const near = records.filter((r) => r.s.above).sort((a, b) => a.s.above!.gap - b.s.above!.gap).slice(0, 3)
  if (!near.length) return h('p', { class: 'block' }, '記録のある譜面はすべて1位です。')
  return h('div', { class: 'block' },
    h('h3', {}, isMe ? 'もう少しで順位が上がる譜面' : '順位が上がりそうな譜面'),
    h('ul', { class: 'rows' }, ...near.map(({ chart, s }) =>
      h('li', {}, h('a', { class: 'row', href: link(p, chart.beatmap_id) },
        h('span', { class: 'title' }, ...chartTitle(chart)),
        h('span', { class: 'right' },
          h('b', {}, `あと ${num(s.above!.gap)}点`),
          h('small', {}, `${s.rank}位 → ${s.above!.rank}位`)))))))
}

// ---- 譜面の一覧 ----

function chartList(subject: string | null, isMe: boolean, p: string | null, current: string | null): HTMLElement {
  const count = subject ? charts.filter((c) => c.ranked.some((e) => e.user_id === subject)).length : 0
  // 記録がまだ無い人には、空の一覧ではなくすべての譜面を見せる
  const mine = count > 0 && tab === 'mine'
  const list = h('div', {})
  const update = () => {
    const key = songFilter.trim().normalize('NFKC').toLowerCase()
    const items: HTMLElement[] = []
    for (const c of charts) {
      const s = subject ? standingOf(c.ranked, subject) : null
      if (mine && !s) continue
      if (key && !chartName(c).normalize('NFKC').toLowerCase().includes(key)) continue
      const first = c.ranked[0]
      items.push(h('li', {}, h('a', { class: c.beatmap_id === current ? 'row shown' : 'row', href: link(p, c.beatmap_id) },
        h('span', { class: 'title' }, ...chartTitle(c)),
        s
          ? h('span', { class: 'right' },
              h('b', {}, `${s.rank}位`, h('span', { class: 'of' }, ` / ${s.players}人`)),
              h('small', {}, `${num(s.score)}点`, s.above && `・上まで ${num(s.above.gap)}`))
          : h('span', { class: 'right' },
              subject && h('span', { class: 'of' }, '記録なし'),
              h('small', {}, first ? `1位 ${num(first.score)}点・${c.player_count}人` : 'まだ誰も記録していません')))))
    }
    list.replaceChildren(items.length
      ? h('ul', { class: 'rows' }, ...items)
      : h('p', { class: 'hint' }, key ? '当てはまる曲がありません' : 'まだ記録がありません'))
  }
  update()
  const tabButton = (value: typeof tab, label: string) =>
    h('button', { type: 'button', 'data-focus': `tab-${value}`, 'aria-pressed': String(tab === value), onclick: () => { tab = value; render() } }, label)
  return h('section', { class: 'card list' },
    h('h2', {}, '曲ごとの記録'),
    count > 0 && h('div', { class: 'tabs' },
      tabButton('mine', `${isMe ? '自分' : 'この人'}の記録 ${count}`), tabButton('all', `すべての譜面 ${charts.length}`)),
    h('input', {
      type: 'search', 'aria-label': '曲名で絞り込む', placeholder: '曲名で絞り込む', value: songFilter,
      oninput: (e: Event) => { songFilter = (e.target as HTMLInputElement).value; update() },
    }),
    list)
}

// ---- 1つの譜面のランキング ----

function ranking(c: ChartView, subject: string | null, isMe: boolean, p: string | null): HTMLElement {
  const s = subject ? standingOf(c.ranked, subject) : null
  const myId = me()
  const focus = [subject, myId].filter((x): x is string => x !== null)
  const rows = expanded === c.beatmap_id ? c.ranked : condense(c.ranked, focus)
  const mine = !isMe && myId ? standingOf(c.ranked, myId) : null
  const who = isMe ? 'あなた' : players.get(subject ?? '')?.name ?? ''
  const showAll = () => { expanded = c.beatmap_id; render() }
  return h('section', { class: 'card ranking', id: 'ranking' },
    h('a', { class: 'back', href: link(p, null) }, '← 記録の一覧'),
    h('h2', {}, ...chartTitle(c)),
    h('p', { class: 'hint' }, `${num(c.player_count)}人が ${num(c.play_count)}回プレイ`),
    s && h('div', { class: 'standing' },
      h('p', { class: 'big' }, h('small', {}, h('bdi', {}, who), ' '), `${s.rank}位`, h('span', { class: 'of' }, ` / ${s.players}人`)),
      h('p', {}, s.above
        ? h('span', {}, `${s.above.rank}位の `, nameOf(s.above.name), ' まで ', h('b', {}, `あと ${num(s.above.gap)}点`))
        : 'この譜面の1位です'),
      mine && h('p', {}, `あなたは ${mine.rank}位で、`, h('b', {},
        mine.score === s.score ? '同じ点数です' : `${num(Math.abs(mine.score - s.score))}点${mine.score > s.score ? '上' : '下'}です`)),
      h('button', { type: 'button', onclick: () => share(
        `Senirenol Bloom「${chartName(c)}」${s.rank}位 / ${s.players}人 (${num(s.score)}点) ${players.get(subject!)?.name ?? ''}`,
        link(publicTag(subject!), c.beatmap_id)) }, 'この記録を共有'),
      !myId && h('button', { type: 'button', class: 'quiet', onclick: openFinder }, '自分を探す')),
    subject && !s && h('p', { class: 'standing' }, `${isMe ? 'あなた' : 'この人'}の記録はまだありません。${c.ranked.length ? `${num(c.ranked.at(-1)!.score)}点を超えると ${c.ranked.at(-1)!.rank}位に入れます。` : '最初の1人になれます。'}`),
    c.ranked.length
      ? h('table', {},
          h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, '順位'), h('th', { scope: 'col' }, 'プレイヤー'), h('th', { scope: 'col' }, 'スコア'))),
          h('tbody', {}, ...rows.map((e) => e === null
            ? h('tr', { class: 'gap' }, h('td', { colspan: 3 }, h('button', { type: 'button', class: 'quiet', onclick: showAll }, '全員を表示')))
            : h('tr', { class: e.user_id === myId ? 'mine' : e.user_id === subject ? 'viewed' : false },
                h('td', {}, String(e.rank)),
                h('td', {},
                  h('a', { href: link(e.user_id === myId ? null : publicTag(e.user_id), c.beatmap_id) }, nameOf(e.player_name)),
                  e.user_id === myId && h('span', { class: 'you' }, 'あなた')),
                h('td', {}, num(e.score))))))
      : h('p', { class: 'hint' }, 'まだ誰も記録していません'))
}

// ---- 画面全体 ----

function render() {
  // 作り直しで、キーボード操作の位置が失われないようにする
  const focused = (document.activeElement as HTMLElement | null)?.dataset.focus
  draw()
  if (focused) document.querySelector<HTMLElement>(`[data-focus="${focused}"]`)?.focus()
}

function draw() {
  const app = document.querySelector<HTMLElement>('#app')!
  const q = params()
  const header = h('header', {},
    h('h1', {}, h('a', { href: '#' }, 'Senirenol Bloom ', h('span', {}, 'ランキング'))),
    state === 'ready' && h('button', { type: 'button', class: 'quiet', 'data-focus': 'refresh', onclick: () => refresh() }, '更新'))
  if (state !== 'ready') {
    app.replaceChildren(header, h('div', { class: 'notice', role: 'status' },
      state === 'loading' ? 'ランキングを読み込んでいます…' : h('p', {}, 'ランキングを読み込めませんでした。少し待ってから、もう一度お試しください。'),
      state === 'error' && h('button', { type: 'button', onclick: () => refresh() }, 'もう一度読み込む')))
    return
  }
  const p = q.get('p')
  const viewed = p ? [...players.values()].find((x) => x.tag === p)?.id ?? null : null
  const myId = me()
  const subject = viewed ?? myId
  const isMe = subject !== null && subject === myId
  const keep = viewed && !isMe ? p : null
  const records = subject ? recordsOf(subject) : []

  const c = q.get('c')
  const picked = charts.find((x) => x.beatmap_id === c)
  // PCでは右側が空かないよう、狙いやすい譜面か、よく遊ばれている譜面を出しておく
  const nearest = records.filter((r) => r.s.above).sort((a, b) => a.s.above!.gap - b.s.above!.gap)[0]
  const shown = picked ?? nearest?.chart ?? records[0]?.chart ?? charts.reduce<ChartView | undefined>((a, b) => (a && a.play_count >= b.play_count ? a : b), undefined)

  app.classList.toggle('picked', Boolean(picked))
  app.replaceChildren(
    header,
    ...(p && !viewed ? [h('p', { class: 'notice' }, 'リンクのプレイヤーが見つかりませんでした。')] : []),
    ...(c && !picked ? [h('p', { class: 'notice' }, 'リンクの譜面が見つかりませんでした。')] : []),
    h('main', {},
      h('div', { class: 'left' },
        subject === null || changingMe ? finder() : summary(subject, isMe, records, keep),
        charts.length ? chartList(subject, isMe, keep, shown?.beatmap_id ?? null) : h('p', { class: 'notice' }, 'まだ譜面が登録されていません。')),
      h('div', { class: 'detail' }, shown && ranking(shown, subject, isMe, keep))),
  )
}

// ---- 読み込み ----

async function get<T>(path: string): Promise<T> {
  const res = await fetch(API + path)
  if (!res.ok) throw new Error(`${path}: ${res.status}`)
  return res.json()
}

let loading = false
async function refresh(quiet = false) {
  if (loading) return
  loading = true
  if (!quiet && state !== 'ready') {
    state = 'loading'
    render()
  }
  try {
    const [rankings, songs] = await Promise.all([
      get<Chart[]>('/charts/ranking?limit=100000'),
      get<Song[]>('/songs/playcount'),
    ])
    const label = chartLabeler(songs)
    charts = rankings.map((c) => ({ ...c, ...label(c.beatmap_id), ranked: rankEntries(c.top) }))
    players = new Map()
    for (const { ranked } of charts) {
      for (const e of ranked) {
        const old = players.get(e.user_id)
        if (old) {
          old.records++
          old.best = Math.min(old.best, e.rank)
        } else players.set(e.user_id, { id: e.user_id, name: e.player_name, tag: publicTag(e.user_id), records: 1, best: e.rank })
      }
    }
    state = 'ready'
    loadedAt = Date.now()
    remember()
    render()
    if (!quiet && toastReady) toast('最新の記録です')
    toastReady = true
    void loadStats()
  } catch (e) {
    console.error(e)
    if (state === 'ready') toast('更新できませんでした。前の内容を表示しています')
    else {
      state = 'error'
      render()
    }
  } finally {
    loading = false
  }
}
let toastReady = false

function remember() {
  const id = me()
  if (!id) return
  const now = Object.fromEntries(recordsOf(id).map(({ chart, s }) => [chart.beatmap_id, { score: s.score, rank: s.rank }]))
  save(SEEN_KEY, JSON.stringify({ user: id, charts: updateSeen(loadSeen(id), now, Date.now()) } satisfies SeenStore))
}

async function loadStats() {
  const id = me()
  if (!id) return
  try {
    // 記録がまだ無い人は、ランキングに名前が載っていない
    if (!players.has(id)) {
      const res = await fetch(`${API}/users/${id}`)
      if (me() !== id) return
      if (res.status === 404) {
        save(ME_KEY, null)
        render()
        toast('このプレイヤーは登録されていません。名前で探してください')
        return
      }
      if (res.ok) stats = { id, plays: 0, name: (await res.json()).name }
    } else {
      const s = await get<{ total_plays: number }>(`/users/${id}/stats`)
      if (me() !== id) return
      stats = { id, plays: s.total_plays }
    }
    // 入力の途中で画面を作り直さない
    if (!(document.activeElement instanceof HTMLInputElement)) render()
  } catch (e) {
    console.error(e)
  }
}

let listScroll = 0
let wasPicked = params().has('c')
window.addEventListener('hashchange', () => {
  const before = me()
  takeUserFromUrl()
  // 開いたままのタブにゲームから戻ってきたときも、最新の記録にする
  if (me() !== before) void refresh(true)
  const picked = params().has('c')
  const narrow = matchMedia('(max-width: 859px)').matches
  if (narrow && picked && !wasPicked) listScroll = window.scrollY
  changingMe = false
  render()
  if (narrow) window.scrollTo(0, picked ? 0 : wasPicked ? listScroll : 0)
  wasPicked = picked
})
// 遊び終わってページに戻ってきたら、読み直す
document.addEventListener('visibilitychange', () => {
  const typing = document.activeElement instanceof HTMLInputElement
  if (!document.hidden && !typing && Date.now() - loadedAt > 15_000) void refresh(true)
})

takeUserFromUrl()
void refresh()
