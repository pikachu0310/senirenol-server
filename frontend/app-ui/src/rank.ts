// 画面に依存しない計算。順位・点差・譜面名の読み取りをまとめている。

export type Entry = { user_id: string; player_name: string; score: number }
export type Chart = {
  beatmap_id: string
  player_count: number
  play_count: number
  top: Entry[] | null
}
export type Song = { song_name: string; play_count: number }

export type Ranked = Entry & { rank: number }
export type Standing = {
  rank: number
  score: number
  players: number
  /** 1つ上の順位の人。1位なら null */
  above: { rank: number; name: string; gap: number } | null
}

/** 同じ点数は同じ順位にする (1位, 2位, 2位, 4位) */
export function rankEntries(top: Entry[] | null): Ranked[] {
  const out: Ranked[] = []
  for (const [i, e] of (top ?? []).entries()) {
    const prev = out[i - 1]
    out.push({ ...e, rank: prev && prev.score === e.score ? prev.rank : i + 1 })
  }
  return out
}

export function standingOf(ranked: Ranked[], userId: string): Standing | null {
  const me = ranked.find((e) => e.user_id === userId)
  if (!me) return null
  // 自分より点の高い人の中で、いちばん近い人
  const above = ranked.filter((e) => e.score > me.score).at(-1)
  return {
    rank: me.rank,
    score: me.score,
    players: ranked.length,
    above: above ? { rank: above.rank, name: above.player_name, gap: above.score - me.score } : null,
  }
}

const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

const DIFFICULTY = /[_-](past|present|future|lycoris|parallel)$/i

/**
 * ランキングのAPIは曲名と難易度を返さないので、譜面ID (例: songY_future) から読み取り、
 * 曲名の一覧と照らす。読み取れないときは譜面IDをそのまま見せる。
 */
export function chartLabeler(songs: Song[]) {
  const names = new Map<string, string | null>()
  for (const { song_name } of songs) {
    const key = normalize(song_name)
    // 同じ読みになる曲が2つあるときは、取り違えないよう使わない
    names.set(key, names.has(key) ? null : song_name)
  }
  return (beatmapId: string): { song: string; difficulty: string } => {
    const m = beatmapId.match(DIFFICULTY)
    if (!m) return { song: names.get(normalize(beatmapId)) || beatmapId, difficulty: '' }
    const base = beatmapId.slice(0, m.index)
    return {
      song: names.get(normalize(base)) || base,
      difficulty: m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(),
    }
  }
}

/** 上位と、注目する人の前後だけを残す。間が空く所には null を入れる */
export function condense(ranked: Ranked[], focus: string[], head = 10, around = 2): (Ranked | null)[] {
  const keep = new Set<number>()
  for (let i = 0; i < Math.min(head, ranked.length); i++) keep.add(i)
  ranked.forEach((e, i) => {
    if (!focus.includes(e.user_id)) return
    for (let j = Math.max(0, i - around); j <= Math.min(ranked.length - 1, i + around); j++) keep.add(j)
  })
  const out: (Ranked | null)[] = []
  let last = -1
  for (const i of [...keep].sort((a, b) => a - b)) {
    // 1人だけ隠しても短くならないので、その人は見せる
    if (i - last === 2) out.push(ranked[i - 1])
    else if (i - last > 2) out.push(null)
    out.push(ranked[i])
    last = i
  }
  if (last < ranked.length - 1) out.push(null)
  return out
}

/**
 * 共有リンクに入れる短い印。user_id は名前の変更やスコアの登録に使う値なので、
 * リンクにはそのまま載せず、元に戻せない値にする。
 */
export function publicTag(userId: string): string {
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (const ch of userId.toLowerCase()) {
    const c = ch.charCodeAt(0)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

export type Seen = Record<string, { score: number; rank: number; from?: { score: number; rank: number } | null; at?: number }>

/** 前に見たときの記録と比べ、変わった譜面に「変わる前」を残す */
export function updateSeen(seen: Seen | null, now: Record<string, { score: number; rank: number }>, at: number): Seen {
  const out: Seen = {}
  for (const [id, { score, rank }] of Object.entries(now)) {
    const old = seen?.[id]
    if (!seen) out[id] = { score, rank }
    else if (!old) out[id] = { score, rank, from: null, at }
    else if (old.score !== score || old.rank !== rank) {
      out[id] = { score, rank, from: { score: old.score, rank: old.rank }, at }
    } else out[id] = old
  }
  return out
}
