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

    await delay(3000);

    // Look for and click "Continue" button
    console.log('  Looking for Continue button...');

    try {
      const continueButtons = await page.$$('button, a, [role="button"]');
      for (const button of continueButtons) {
        const text = await page.evaluate(el => el.textContent?.toLowerCase() || '', button);
        if (text.includes('continue') || text.includes('next') || text.includes('proceed')) {
          await button.click();
          console.log('  Clicked Continue button');
          break;
        }
      }
    } catch (e) {
      console.log('  Error clicking continue:', e.message);
    }

    await delay(3000);

    // Check for available dates
    console.log('  Checking for available dates...');

    const pageText = await page.evaluate(() => document.body.innerText.toLowerCase());

    // Check for signs of NO availability
    const noAvailabilityIndicators = [
      'no available',
      'no appointments',
      'fully booked',
      'no slots',
      'unavailable',
      'no times available',
      'no dates available',
      'nothing available',
    ];

    // Check for signs of availability (calendar, selectable dates, etc.)
    const availabilityIndicators = [
      'select a date',
      'select a time',
      'book now',
      'choose a date',
      'pick a time',
      'click to select',
    ];

    const hasNoAvailability = noAvailabilityIndicators.some(indicator => pageText.includes(indicator));
    const hasAvailability = availabilityIndicators.some(indicator => pageText.includes(indicator));

    // Check for clickable date elements (calendar)
    const dateElements = await page.$$('[class*="available"], [class*="selectable"], [class*="open"], button[class*="date"], [class*="slot"]:not([class*="unavailable"])');
    const hasClickableDates = dateElements.length > 0;

    console.log(`  No availability indicators: ${hasNoAvailability}`);
    console.log(`  Availability indicators: ${hasAvailability}`);
    console.log(`  Clickable date elements: ${hasClickableDates}`);

    await browser.close();

    // Determine if slots are available
    if ((hasAvailability || hasClickableDates) && !hasNoAvailability) {
      console.log('  >>> SLOTS MAY BE AVAILABLE! <<<');
      await sendDiscordNotification(
        `🎉 **UNSW ID Card 예약 가능!**\n\n` +
        `슬롯이 열렸을 수 있어요! 지금 바로 확인하세요:\n\n` +
        `🔗 ${CONFIG.url}`
      );
      return { available: true };
    } else {
      console.log('  No slots available.');
      return { available: false };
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
