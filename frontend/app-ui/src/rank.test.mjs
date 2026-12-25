import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chartLabeler, condense, publicTag, rankEntries, standingOf, updateSeen } from './rank.ts'

const e = (id, score) => ({ user_id: id, player_name: id.toUpperCase(), score })

test('同点は同じ順位で、次の順位は人数ぶん飛ぶ', () => {
  const r = rankEntries([e('a', 9), e('b', 8), e('c', 8), e('d', 7)])
  assert.deepEqual(r.map((x) => x.rank), [1, 2, 2, 4])
  assert.deepEqual(rankEntries(null), [])
})

test('点差は、自分より点の高い一番近い人と比べる', () => {
  const r = rankEntries([e('a', 9), e('b', 8), e('c', 8), e('d', 5)])
  assert.deepEqual(standingOf(r, 'c'), { rank: 2, score: 8, players: 4, above: { rank: 1, name: 'A', gap: 1 } })
  assert.equal(standingOf(r, 'd').above.rank, 2)
  assert.equal(standingOf(r, 'a').above, null)
  assert.equal(standingOf(r, 'x'), null)
})

test('譜面IDから曲名と難易度を読み取り、分からなければIDを見せる', () => {
  const label = chartLabeler([{ song_name: 'Song Y' }, { song_name: 'A B' }, { song_name: 'AB' }])
  assert.deepEqual(label('songY_future'), { song: 'Song Y', difficulty: 'Future' })
  assert.deepEqual(label('zzz_1'), { song: 'zzz_1', difficulty: '' })
  assert.deepEqual(label('ab_past'), { song: 'ab', difficulty: 'Past' })
})

test('上位と自分の前後だけを残す', () => {
  const r = rankEntries(Array.from({ length: 30 }, (_, i) => e(`u${i}`, 100 - i)))
  const ranks = (f, h, a) => condense(r, f, h, a).map((x) => x?.rank ?? null)
  assert.deepEqual(ranks(['u19'], 3, 1), [1, 2, 3, null, 19, 20, 21, null])
  assert.deepEqual(ranks(['u5'], 3, 1), [1, 2, 3, 4, 5, 6, 7, null])
  assert.deepEqual(ranks(['u29'], 1, 1), [1, null, 29, 30])
})

test('共有リンクの印は安定していて、user_id を含まない', () => {
  const id = '00000000-0000-4000-8000-000000000001'
  assert.equal(publicTag(id), publicTag(id.toUpperCase()))
  assert.notEqual(publicTag(id), publicTag(id.replace(/1$/, '2')))
  assert.ok(!id.includes(publicTag(id)))
})

test('前に見たときとの違いを、次に変わるまで残す', () => {
  const first = updateSeen(null, { a: { score: 1, rank: 5 } }, 10)
  assert.equal(first.a.at, undefined)
  const second = updateSeen(first, { a: { score: 2, rank: 3 }, b: { score: 1, rank: 1 } }, 20)
  assert.deepEqual(second.a, { score: 2, rank: 3, from: { score: 1, rank: 5 }, at: 20 })
  assert.equal(second.b.from, null)
  assert.deepEqual(updateSeen(second, { a: { score: 2, rank: 3 } }, 30).a, second.a)
})
