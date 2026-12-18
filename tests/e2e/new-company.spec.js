import { test, expect } from '@playwright/test'
import { signUp, openWizard, pickWarrior, setWizardIp, createCompany, waitForSaved, openCompany, openCompanyList } from './helpers.js'

test.describe('New Company wizard', () => {
  test.beforeEach(async ({ page }) => { await signUp(page) })

  test('cannot begin without a warrior', async ({ page }) => {
    await openWizard(page)
    await expect(page.locator('.ncp-btn--primary')).toBeDisabled()
    await expect(page.locator('.ncp-footer-hint')).toHaveText(/choose at least one warrior/i)
    await pickWarrior(page, 0, 'Fighter')
    await expect(page.locator('.ncp-btn--primary')).toBeEnabled()
  })

  test('on a narrow phone both footer buttons fit the screen', async ({ page }) => {
    await page.setViewportSize({ width: 360, height: 780 })
    await openWizard(page)
    const fits = async width => {
      const boxes = []
      for (const btn of await page.locator('.ncp-footer .ncp-btn').all()) {
        const box = await btn.boundingBox()
        expect(box.x).toBeGreaterThanOrEqual(0)
        expect(box.x + box.width).toBeLessThanOrEqual(width)
        expect(box.height).toBeGreaterThanOrEqual(44)
        // the label is inside the button, not spilling out of it
        expect(await btn.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
        boxes.push(box)
      }
      // side by side, not on top of each other
      expect(boxes[0].x + boxes[0].width).toBeLessThanOrEqual(boxes[1].x)
      return boxes
    }
    // empty: the hint sits on its own line above the buttons
    const [first] = await fits(360)
    const hint = await page.locator('.ncp-footer-hint').boundingBox()
    expect(hint.y + hint.height).toBeLessThanOrEqual(first.y)
    await page.locator('.ncp-mode-pill', { hasText: /campaign/i }).click()
    await expect(page.locator('.ncp-btn--primary')).toHaveText(/begin campaign/i)
    await fits(360) // the longest label
    await page.setViewportSize({ width: 320, height: 640 })
    await fits(320) // the narrowest phones
    await pickWarrior(page, 0, 'Fighter')
    await fits(320)
  })

  test('a class can only be picked once', async ({ page }) => {
    await openWizard(page)
    await page.locator('.ncp-party .ncp-tile-main').nth(0).click()
    const allClasses = await page.locator('.wcp-item').count()
    await page.locator('.wcp-item').filter({ has: page.locator('.wcp-name', { hasText: /^fighter$/i }) }).click()
    await page.locator('.ncp-party .ncp-tile-main').nth(1).click()
    await expect(page.locator('.wcp-name', { hasText: /^fighter$/i })).toHaveCount(0)
    await expect(page.locator('.wcp-item')).toHaveCount(allClasses - 1)
  })

  test('IP is capped at 20 and the counter tracks company size', async ({ page }) => {
    await openWizard(page)
    await setWizardIp(page, 20)
    await expect(page.locator('.ncp-mode-explain .ncp-stepper-btn').last()).toBeDisabled()
    const meta = page.locator('.ncp-section-meta').first()
    await expect(meta).toHaveText('3 / 8')
    await page.locator('.ncp-add-warrior-btn').click()
    await expect(meta).toHaveText('4 / 8')
    await page.locator('.ncp-tile-remove').nth(3).click()
    await expect(meta).toHaveText('3 / 8')
    for (let i = 0; i < 5; i++) await page.locator('.ncp-add-warrior-btn').click()
    await expect(meta).toHaveText('8 / 8')
    await expect(page.locator('.ncp-add-warrior-btn')).toHaveText(/company full/i)
  })

  test('"No Mark" stays no mark in the builder', async ({ page }) => {
    await createCompany(page, { warriors: ['Brute'] })
    await expect(page.locator('.ch-sigil-label')).toHaveText(/no mark/i)
  })

  test('a created company is saved to the account and reloads intact', async ({ page }) => {
    await createCompany(page, { name: 'Persisted Co', warriors: ['Knight', 'Scout', 'Brute'], ip: 3 })
    await waitForSaved(page)
    await page.reload()
    await openCompany(page, 'Persisted Co')
    for (const w of ['Knight', 'Scout', 'Brute']) await expect(page.locator('.slot-number', { hasText: w })).toBeVisible()
  })

  test('randomize → accept → saved', async ({ page }) => {
    await openWizard(page)
    await page.locator('.ncp-btn--ghost').click()
    const name = await page.getByPlaceholder('Name your company…').inputValue()
    expect(name.length).toBeGreaterThan(0)
    await page.locator('.ncp-btn--primary').click()
    await waitForSaved(page)
    await page.reload()
    await openCompanyList(page)
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible()
  })

  test('campaign: Randomize works on the new company screen and gives no IP', async ({ page }) => {
    await openWizard(page)
    await page.getByRole('button', { name: 'Campaign' }).click()
    await page.locator('.ncp-btn--ghost', { hasText: 'Randomize' }).click()
    await expect(page.locator('.ncp-btn--ghost')).toHaveText(/Roll Again/)
    await page.locator('.ncp-btn--primary').click()
    await expect(page.locator('[data-testid="campaign-panel"] .ch-camp-title')).toHaveText(/Game 1/i)
    await expect(page.locator('.lr-ip-summary.is-due')).toHaveCount(0)
  })

  test('campaign: starting IP, then record a game through the End of Game steps', async ({ page }) => {
    await openWizard(page)
    await page.getByRole('button', { name: 'Campaign' }).click()
    await expect(page.locator('.ncp-mode-desc')).toContainText('Campaign play')
    await pickWarrior(page, 0, 'Fighter')
    await page.locator('.ncp-tile-ip button[aria-label="More IP"]').first().click()
    await expect(page.locator('.ncp-tile-ip span').first()).toHaveText('1 IP')
    await page.locator('.ncp-btn--primary').click()
    await expect(page.getByLabel('Company Settings')).toBeVisible()
    await page.locator('.topbar-menu-btn').click()
    await page.locator('.app-menu-row', { hasText: 'End of game' }).click()
    // Result, the fallen (nobody), award the survivor point, review, record
    await page.locator('.eog-result[data-result="win"]').click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-pick').first().click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-scenario-input').fill('The Ascent')
    await page.locator('.eog-record-btn').click()
    const panel = page.locator('[data-testid="campaign-panel"]')
    await expect(panel.locator('.ch-camp-title')).toHaveText('Game 2')
    await expect(panel.locator('.cmp-pip.is-win')).toHaveCount(1)
    // Campaign menu -> Log opens the full-screen campaign log; By game shows the game cards
    await panel.getByTestId('campaign-menu').click()
    await page.getByTestId('cmp-set-log').click()
    const log = page.getByRole('dialog', { name: /campaign log/i })
    await log.getByRole('button', { name: 'By game' }).click()
    await expect(log.locator('.cmp-log-game[data-game="1"]')).toContainText('The Ascent')

    // Edit game 1 from its card: one editor for the whole game (the latest game, so the full
    // End of Game sheet, prefilled); its review has the scenario name
    const card = log.locator('.cmp-log-game[data-game="1"]')
    await card.getByRole('button', { name: 'Edit game 1' }).click()
    const edit = page.locator('.eog-sheet').last()
    await expect(edit.locator('.co-sheet-title')).toHaveText('EDIT GAME 1')
    await edit.locator('.eog-next-btn').click()                     // who fell
    await edit.locator('.eog-next-btn').click()                     // award
    await edit.locator('.eog-next-btn').click()                     // review
    await edit.locator('.eog-scenario-input').fill('The Long Night')
    await edit.getByRole('button', { name: 'Save changes' }).click()
    await expect(card.locator('.cmp-log-scenario')).toHaveText('The Long Night')
    // Escape closes the editor without closing the log
    await card.getByRole('button', { name: 'Edit game 1' }).click()
    await page.keyboard.press('Escape')
    await expect(page.locator('.eog-sheet')).toHaveCount(0)
    await expect(log).toBeVisible()
    await expect(card.locator('.cmp-log-scenario')).toHaveText('The Long Night')
  })

  test('campaign: Play warns about unspent IP; Spend IP stays in the builder, Play anyway starts', async ({ page }) => {
    await openWizard(page)
    await page.getByRole('button', { name: 'Campaign' }).click()
    await pickWarrior(page, 0, 'Fighter')
    await page.locator('.ncp-btn--primary').click()
    await expect(page.getByLabel('Company Settings')).toBeVisible()
    // A defeat: the survivor point gives the Fighter 1 IP to spend
    await page.locator('.topbar-menu-btn').click()
    await page.locator('.app-menu-row', { hasText: 'End of game' }).click()
    await page.locator('.eog-result[data-result="loss"]').click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-pick').first().click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-record-btn').click()
    await expect(page.locator('.lr-ip-summary.is-due')).toHaveText(/1 IP to spend/i)

    await page.locator('.builder-play-pill').click()
    const sheet = page.locator('.unspent-ip-sheet')
    await expect(sheet.locator('.co-sheet-title')).toHaveText('UNSPENT IP')
    await expect(sheet.locator('.unspent-ip-list li')).toHaveCount(1)
    await expect(sheet.locator('.unspent-ip-list li')).toContainText(/Fighter/i)
    await expect(sheet.locator('.unspent-ip-list li')).toContainText(/1 IP/i)
    // Spend IP: back to the builder, nothing started
    await sheet.getByRole('button', { name: 'Spend IP' }).click()
    await expect(sheet).toHaveCount(0)
    await expect(page.locator('[data-testid="campaign-panel"]')).toBeVisible()
    await expect(page.locator('.tk-card')).toHaveCount(0)
    // Play anyway: play mode as usual
    await page.locator('.builder-play-pill').click()
    await page.locator('.unspent-ip-sheet').getByRole('button', { name: 'Play anyway' }).click()
    await expect(page.locator('.tk-card').first()).toBeVisible()
  })

  test('campaign: undo the latest game from the campaign settings gear', async ({ page }) => {
    await openWizard(page)
    await page.getByRole('button', { name: 'Campaign' }).click()
    await pickWarrior(page, 0, 'Fighter')
    await page.locator('.ncp-btn--primary').click()
    await expect(page.getByLabel('Company Settings')).toBeVisible()
    await page.locator('.topbar-menu-btn').click()
    await page.locator('.app-menu-row', { hasText: 'End of game' }).click()
    await page.locator('.eog-result[data-result="win"]').click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-pick').first().click()
    await page.locator('.eog-next-btn').click()
    await page.locator('.eog-record-btn').click()
    const panel = page.locator('[data-testid="campaign-panel"]')
    await expect(panel.locator('.cmp-pip.is-win')).toHaveCount(1)
    // No undo button in the panel: it lives in the campaign menu
    await expect(panel.getByRole('button', { name: /undo game/i })).toHaveCount(0)
    await panel.getByRole('button', { name: 'Campaign menu' }).click()
    await page.getByTestId('cmp-set-undo-game').click()
    await expect(page.locator('.co-sheet-title', { hasText: 'UNDO GAME 1?' })).toBeVisible()
    await page.getByRole('button', { name: 'Undo game 1', exact: true }).click()
    await expect(panel.locator('.cmp-pip.is-win')).toHaveCount(0)
    await expect(panel).toContainText('Game 1')
  })
})
