import fs from 'node:fs';
import puppeteer from 'puppeteer';
import { config } from '../config.js';

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function randBetween(min, max) {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(lo + Math.random() * (hi - lo + 1));
}

/**
 * Membuka Chrome (jendela terlihat) dengan profil permanen di folder lokal.
 * Login Facebook disimpan di profil ini, jadi password tidak pernah ada di kode atau .env.
 */
export async function launchBotBrowser() {
  fs.mkdirSync(config.botProfileDir, { recursive: true });
  return puppeteer.launch({
    headless: false,
    userDataDir: config.botProfileDir,
    defaultViewport: null,
    args: ['--start-maximized', '--disable-notifications', '--lang=id-ID'],
  });
}

export async function isFacebookLoggedIn(browser) {
  const cookies =
    typeof browser.cookies === 'function' ? await browser.cookies() : await (await browser.pages())[0].cookies();
  return cookies.some((c) => c.name === 'c_user' && String(c.domain).includes('facebook.com'));
}
