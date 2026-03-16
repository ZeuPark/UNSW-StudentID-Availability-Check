const puppeteer = require('puppeteer');

// Helper function to wait
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));

// Configuration
const CONFIG = {
  url: 'https://app.qtrac.com/scheduler-execution?c-id=0ec4181c-e500-47e0-98a5-690d783bfefb&s-id=486a1a5c-3ef3-4113-afb4-f2b05862523c&type=AB&b-id=e1bbea61-5b10-4405-a90e-4cd5644ac85a',
  discordWebhookUrl: process.env.DISCORD_WEBHOOK_URL,
};

// Send Discord notification
async function sendDiscordNotification(message) {
  if (!CONFIG.discordWebhookUrl) {
    console.log('[DISCORD] Missing webhook URL');
    return;
  }

  try {
    const response = await fetch(CONFIG.discordWebhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: message,
        username: 'UNSW ID Checker',
      }),
    });

    if (response.ok) {
      console.log('[DISCORD] Notification sent successfully');
    } else {
      console.log('[DISCORD] Failed to send:', await response.text());
    }
  } catch (error) {
    console.error('[DISCORD] Error:', error.message);
  }
}

// Main check function
async function checkAvailability() {
  const timestamp = new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' });
  console.log(`\n[${timestamp}] Checking for available appointments...`);

  let browser;
  try {
    browser = await puppeteer.launch({
      headless: true,
      args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
    });

    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });

    // Navigate to the qtrac page
    console.log('  Loading qtrac page...');
    await page.goto(CONFIG.url, { waitUntil: 'networkidle2', timeout: 60000 });
    await delay(3000);

    // Look for "ID card appointments" option and click it
    console.log('  Looking for ID card appointments option...');

    let clicked = false;
    try {
      const elements = await page.$$('button, div[role="button"], a, [class*="card"], [class*="service"], [class*="option"], div[class*="item"]');
      for (const element of elements) {
        const text = await page.evaluate(el => el.textContent?.toLowerCase() || '', element);
        if (text.includes('id card') || text.includes('id-card') || text.includes('student id')) {
          await element.click();
          clicked = true;
          console.log('  Clicked on ID card appointments option');
          break;
        }
      }
    } catch (e) {
      console.log('  Could not find ID card option by text search');
    }

    if (!clicked) {
      console.log('  Could not find ID card appointments option');
      await browser.close();
      return { available: false, error: 'Could not find ID card option' };
    }

    await delay(2000);

    // Look for and click "Continue" button
    console.log('  Looking for Continue button...');

    let continueClicked = false;
    try {
      // Try multiple approaches to find Continue button
      const allElements = await page.$$('button, a, [role="button"], span, div');
      for (const element of allElements) {
        const text = await page.evaluate(el => el.textContent?.trim().toLowerCase() || '', element);
        if (text === 'continue' || text === 'next' || text === 'proceed') {
          await element.click();
          continueClicked = true;
          console.log('  Clicked Continue button');
          break;
        }
      }

      // If not found, try clicking by evaluating in page context
      if (!continueClicked) {
        console.log('  Trying alternative method to find Continue...');
        continueClicked = await page.evaluate(() => {
          const elements = document.querySelectorAll('button, a, span, div');
          for (const el of elements) {
            if (el.textContent?.trim().toLowerCase() === 'continue') {
              el.click();
              return true;
            }
          }
          return false;
        });
        if (continueClicked) console.log('  Clicked Continue via alternative method');
      }
    } catch (e) {
      console.log('  Error clicking continue:', e.message);
    }

    if (!continueClicked) {
      console.log('  WARNING: Could not find Continue button!');
    }

    // Wait for page to load after clicking Continue
    await delay(5000);

    // Check for available dates
    console.log('  Checking for available dates...');

    const pageText = await page.evaluate(() => document.body.innerText);
    console.log('  Page text preview:', pageText.substring(0, 300));

    // Check if we're still on the service selection page (Continue didn't work)
    if (pageText.includes('Select a service below')) {
      console.log('  ERROR: Still on service selection page. Continue button not clicked properly.');
      await browser.close();
      return { available: false, error: 'Failed to navigate past service selection' };
    }

    // The EXACT message shown when no slots are available
    const NO_SLOTS_MESSAGE = 'There are no timeslots available';

    const hasNoTimeslots = pageText.includes(NO_SLOTS_MESSAGE);
    console.log(`  "No timeslots" message found: ${hasNoTimeslots}`);

    await browser.close();

    // Only notify if we successfully navigated AND no "no timeslots" message found
    if (hasNoTimeslots) {
      console.log('  No slots available.');
      return { available: false };
    } else {
      console.log('  >>> SLOTS MAY BE AVAILABLE! <<<');
      await sendDiscordNotification(
        `🎉 **UNSW ID Card 예약 가능!**\n\n` +
        `슬롯이 열렸을 수 있어요! 지금 바로 확인하세요:\n\n` +
        `🔗 ${CONFIG.url}`
      );
      return { available: true };
    }

  } catch (error) {
    console.error('  Error during check:', error.message);
    if (browser) {
      await browser.close();
    }
    return { available: false, error: error.message };
  }
}

// Run once (for GitHub Actions)
async function main() {
  console.log('='.repeat(50));
  console.log('UNSW Student ID Card Availability Checker');
  console.log('='.repeat(50));

  const result = await checkAvailability();

  console.log('\nResult:', JSON.stringify(result));
  process.exit(result.error ? 1 : 0);
}

main().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});
