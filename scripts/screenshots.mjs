import { chromium } from 'playwright'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
const browser = await chromium.launch()
try {
  const page = await browser.newPage({
    viewport: { width: 1376, height: 1050 },
    timezoneId: 'Asia/Shanghai',
    offline: true,
  })
  await page.clock.setFixedTime(new Date('2027-04-17T05:30:00Z'))
  await page.goto(pathToFileURL(resolve('portable/geartern.html')).href)
  const shot = async (name) => page.screenshot({ path: 'docs/' + name + '.png' })
  await shot('counter')
  await page.getByRole('button', { name: '中文' }).click()
  await shot('counter-zh')
  await page.setViewportSize({ width: 395, height: 844 })
  await shot('mobile-zh')
  await page.getByRole('button', { name: '归还设备', exact: true }).click()
  await shot('return-zh')
} finally {
  await browser.close()
}
