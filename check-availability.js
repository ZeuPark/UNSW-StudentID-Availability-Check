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
      // Click specifically on "ID Card Appointments" - be very precise
      clicked = await page.evaluate(() => {
        const allElements = document.querySelectorAll('*');
        for (const el of allElements) {
          const text = el.textContent?.trim();
          // Match exactly "ID Card Appointments" (not containing other text)
          if (text === 'ID Card Appointments' || text === 'ID card appointments') {
            el.click();
            return true;
          }
        }
        // Fallback: find element that contains only "ID Card" text
        for (const el of allElements) {
          const text = el.textContent?.trim().toLowerCase();
          if (text && text.includes('id card') && text.includes('appointment') && text.length < 30) {
            el.click();
            return true;
          }
        }
        return false;
      });

      if (clicked) {
        console.log('  Clicked on ID card appointments option');
      }
    } catch (e) {
      console.log('  Could not find ID card option:', e.message);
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
      // The Continue button is an <input type="button" value="Continue">
      continueClicked = await page.evaluate(() => {
        // First try: input button with value="Continue"
        const inputBtn = document.querySelector('input[type="button"][value="Continue"]');
        if (inputBtn) {
          inputBtn.click();
          return true;
        }

        // Second try: button with class containing "primary"
        const primaryBtn = document.querySelector('.lavi-primary-button');
        if (primaryBtn) {
          primaryBtn.click();
          return true;
        }

        // Third try: any element with Continue text
        const allElements = document.querySelectorAll('button, input[type="button"], a');
        for (const el of allElements) {
          const text = el.value || el.textContent || '';
          if (text.trim().toLowerCase() === 'continue') {
            el.click();
            return true;
          }
        }
        return false;
      });

      if (continueClicked) {
        console.log('  Clicked Continue button');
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

    // Check if we accidentally selected the wrong service
    if (pageText.includes('Law & Justice') || pageText.includes('Engineering') || pageText.includes('Arts, Design')) {
      console.log('  ERROR: Wrong service selected! Not ID Card Appointments.');
      await browser.close();
      return { available: false, error: 'Wrong service selected' };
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
