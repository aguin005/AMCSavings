// Loaded by tools/check. Playwright waits 30 seconds for a missing element unless told otherwise.
try {
  const playwright = require(require.resolve('playwright', { paths: [process.cwd(), ...(process.env.NODE_PATH || '').split(':')] }));
  for (const kind of [playwright.chromium, playwright.firefox, playwright.webkit]) {
    const launch = kind.launch.bind(kind);
    kind.launch = async (...options) => {
      const browser = await launch(...options);
      for (const open of ['newContext', 'newPage']) {
        const original = browser[open].bind(browser);
        browser[open] = async (...more) => {
          const opened = await original(...more);
          opened.setDefaultTimeout(5000);
          return opened;
        };
      }
      return browser;
    };
  }
} catch { /* no Playwright here */ }
