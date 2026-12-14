import { expect, test } from 'vitest'
import { petBalanceLayouts } from './video-pet-balance-layout'
import { petBalanceResult, petBalancePresentation } from './video-pet-balance'
import { petBalancePages } from './video-pet-balance-pages'
test('custom balances retain four complete pages, image-only layouts and allowed styles', () => {
  const input = {
    ok: true,
    provider: 'custom',
    shape: 'custom',
    data: {
      views: [
        {
          tag: 'img',
          src: 'https://images.example/pet.png',
          style: { width: '40px', position: 'fixed', background: 'url(https://bad.example)' }
        },
        { tag: 'div', text: 'x'.repeat(140), children: [{ tag: 'strong', text: 'detail' }] },
        { tag: 'span', text: 'third' },
        { tag: 'i', text: 'fourth' }
      ],
      percent: 105
    }
  }
  const result = petBalanceResult(input, 'custom')
  expect(petBalancePresentation(result)).toMatchObject({ text: '余额 / Balance', percent: 100, tier: 5 })
  const pages = petBalanceLayouts(result.data!)
  expect(pages).toHaveLength(4)
  expect(pages[0]).toEqual({ tag: 'img', src: 'https://images.example/pet.png', style: { width: '40px' } })
  expect(pages[1].text).toHaveLength(120)
  expect(
    petBalanceLayouts({ rows: { tag: 'div', text: 'old' }, detailRows: { tag: 'b', text: 'details' } })
  ).toHaveLength(2)
})
test('invalid later pages invalidate the whole result and original node budgets are enforced', () => {
  const row = { tag: 'div', text: 'good' }
  for (const bad of [
    { tag: 'script', text: 'bad' },
    { tag: 'img', src: 'file:///secret' },
    { tag: 'div', children: Array(25).fill(row) }
  ])
    expect(() => petBalanceLayouts({ views: [row, bad] })).toThrow()
  expect(() => petBalanceLayouts({ views: Array(5).fill(row) })).toThrow()
  let deep: object = row
  for (let i = 0; i < 6; i++) deep = { tag: 'div', children: [deep] }
  expect(() => petBalanceLayouts({ rows: deep })).toThrow()
})
test('standard balances expose original decimals, reset countdowns and complete usage pages', () => {
  const pages = petBalancePages(
    {
      ok: true,
      provider: 'quota',
      shape: 'windows',
      data: {
        monthly: 50,
        monthlyCapUsd: 60,
        monthlyResetsAt: '2026-12-12T01:00:00Z',
        usage: { totalTokens: 10, inputTokens: 6, outputTokens: 4, requests: 2, spentUsd: 0.001 }
      }
    },
    Date.parse('2026-12-12T00:00:00Z')
  )
  expect(pages).toHaveLength(3)
  expect(JSON.stringify(pages)).toContain('1h 0m 0s')
  expect(
    JSON.stringify(
      petBalancePages({
        ok: true,
        provider: 'money',
        shape: 'money',
        data: {
          wallets: [{ currency: 'USD', total: '1.000010', toppedUp: '0.000010', granted: '1.000000' }]
        }
      })
    )
  ).toContain('0.000010')
})
