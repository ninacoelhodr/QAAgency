import type { Page } from 'playwright';

export interface PageSnapshot {
  url: string;
  title: string;
  ariaSnapshot: string;
  text: string;
  links: Array<{ text: string; href: string }>;
  forms: FormSnapshot[];
  interactiveElements: InteractiveElement[];
}

export interface FormSnapshot {
  id?: string;
  action?: string;
  method?: string;
  fields: FormField[];
}

export interface FormField {
  type: string;
  name?: string;
  id?: string;
  label?: string;
  placeholder?: string;
  required: boolean;
  selector: string;
}

export interface InteractiveElement {
  role: string;
  name: string;
  selector: string;
  tagName: string;
}

export async function captureSnapshot(page: Page): Promise<PageSnapshot> {
  const url = page.url();
  const title = await page.title();

  const ariaSnapshot = await buildAriaSnapshot(page);
  const text = await page.evaluate(getVisibleText).catch(() => '');
  const links = await page.evaluate(getLinks).catch(() => []);
  const forms = await page.evaluate(getForms).catch(() => []);
  const interactiveElements = await page.evaluate(getInteractiveElements).catch(() => []);

  return { url, title, ariaSnapshot, text, links, forms, interactiveElements };
}

async function buildAriaSnapshot(page: Page): Promise<string> {
  try {
    // Use Playwright's built-in ARIA snapshot string (available in 1.x)
    const snapshot = await page.locator('body').ariaSnapshot().catch(() => null);
    if (snapshot) return snapshot.slice(0, 3000);
  } catch {
    // fallback below
  }

  // Fallback: extract key aria attributes from the DOM
  try {
    return await page.evaluate(extractAriaFallback);
  } catch {
    return '';
  }
}

function getVisibleText(): string {
  return (document.body?.innerText ?? '').slice(0, 2000);
}

function getLinks(): Array<{ text: string; href: string }> {
  return Array.from(document.querySelectorAll('a[href]'))
    .slice(0, 50)
    .map(a => ({
      text: (a as HTMLAnchorElement).innerText.trim().slice(0, 80),
      href: (a as HTMLAnchorElement).href,
    }))
    .filter(l => l.text && !l.href.startsWith('javascript:'));
}

function getForms(): FormSnapshot[] {
  return Array.from(document.forms).map(form => {
    const fields = Array.from(form.elements)
      .filter(
        (el): el is HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement =>
          el instanceof HTMLInputElement ||
          el instanceof HTMLSelectElement ||
          el instanceof HTMLTextAreaElement
      )
      .filter(el => (el as HTMLInputElement).type !== 'hidden')
      .map(el => {
        const labelEl = el.id ? document.querySelector(`label[for="${el.id}"]`) : null;
        const label =
          labelEl?.textContent?.trim() ??
          el.getAttribute('placeholder') ??
          el.getAttribute('aria-label') ??
          '';
        const selector =
          el.id ? `#${el.id}` : el.name ? `[name="${el.name}"]` : el.tagName.toLowerCase();

        return {
          type: el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase(),
          name: el.name || undefined,
          id: el.id || undefined,
          label: label || undefined,
          placeholder: el instanceof HTMLInputElement ? el.placeholder || undefined : undefined,
          required: (el as HTMLInputElement).required ?? false,
          selector,
        } as FormField;
      });

    return {
      id: form.id || undefined,
      action: form.action || undefined,
      method: form.method || undefined,
      fields,
    };
  });
}

function getInteractiveElements(): InteractiveElement[] {
  const results: InteractiveElement[] = [];
  const selectors = [
    'button',
    'a[href]',
    'input:not([type=hidden])',
    'select',
    'textarea',
    '[role="button"]',
    '[role="link"]',
    '[role="menuitem"]',
    '[role="tab"]',
  ];

  const seen = new Set<string>();

  document.querySelectorAll(selectors.join(',')).forEach(el => {
    const element = el as HTMLElement;
    const name =
      element.getAttribute('aria-label') ??
      element.getAttribute('placeholder') ??
      element.textContent?.trim().slice(0, 60) ??
      '';

    if (!name || seen.has(name)) return;
    seen.add(name);

    const id = element.id ? `#${element.id}` : '';
    const testId = element.getAttribute('data-testid')
      ? `[data-testid="${element.getAttribute('data-testid')}"]`
      : '';
    const ariaLabel = element.getAttribute('aria-label')
      ? `[aria-label="${element.getAttribute('aria-label')}"]`
      : '';
    const selector = id || testId || ariaLabel || element.tagName.toLowerCase();

    results.push({
      role: element.getAttribute('role') ?? element.tagName.toLowerCase(),
      name,
      selector,
      tagName: element.tagName.toLowerCase(),
    });
  });

  return results.slice(0, 40);
}

function extractAriaFallback(): string {
  const interactiveRoles = ['button', 'link', 'textbox', 'combobox', 'checkbox', 'radio', 'navigation', 'main', 'search'];
  const lines: string[] = [];

  document.querySelectorAll('[role],[aria-label],button,a,input,select,nav,main').forEach(el => {
    const element = el as HTMLElement;
    const role = element.getAttribute('role') ?? element.tagName.toLowerCase();
    const label =
      element.getAttribute('aria-label') ??
      element.getAttribute('placeholder') ??
      element.textContent?.trim().slice(0, 50);

    if (label) {
      lines.push(`${role}: "${label}"`);
    }
  });

  return lines.slice(0, 80).join('\n');
}
