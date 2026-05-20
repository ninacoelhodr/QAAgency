import { z } from 'zod';
import { BaseAgent, type AgentContext } from './base-agent.js';
import { promptCredentials } from '../cli/prompts.js';

export interface Credentials {
  username: string;
  password?: string;
}

const LoginFormSchema = z.object({
  hasLoginForm: z.boolean(),
  usernameSelector: z.string().optional(),
  passwordSelector: z.string().optional(),
  submitSelector: z.string().optional(),
  confidence: z.number().min(0).max(1),
});

export class AuthAgent extends BaseAgent {
  constructor(ctx: AgentContext) {
    super(ctx);
  }

  async detectAndLogin(credentials?: Credentials): Promise<boolean> {
    this.log('Checking for authentication requirements...');

    const snapshot = await this.browser.snapshot();
    const hasAuth = this.quickDetectAuth(snapshot);

    if (!hasAuth) {
      this.log('No login required.');
      return true;
    }

    this.log('Login page detected.');

    // Get credentials
    const creds = await this.resolveCredentials(credentials);
    if (!creds) {
      this.log('No credentials provided, skipping login.');
      return false;
    }

    return this.performLogin(creds);
  }

  async detectLoginPage(): Promise<boolean> {
    const snapshot = await this.browser.snapshot();
    return this.quickDetectAuth(snapshot);
  }

  private quickDetectAuth(snapshot: Awaited<ReturnType<typeof this.browser.snapshot>>): boolean {
    const text = (snapshot.url + snapshot.title + snapshot.ariaSnapshot + snapshot.text).toLowerCase();
    const loginSignals = [
      'login', 'sign in', 'signin', 'log in',
      'username', 'password', 'email address',
      'authentication', 'authenticate',
    ];
    return loginSignals.some(s => text.includes(s));
  }

  private async resolveCredentials(provided?: Credentials): Promise<Credentials | null> {
    if (provided?.username && provided?.password) {
      return provided;
    }

    if (provided?.username && !provided.password) {
      return this.withPrompt('Logging in...', async () => {
        this.log('Username provided, requesting password...');
        const { password } = await promptCredentials(provided.username);
        return { username: provided.username!, password };
      });
    }

    // Interactive prompt
    return this.withPrompt('Logging in...', async () => {
      this.log('Requesting credentials from user...');
      const { username, password } = await promptCredentials();
      return { username, password };
    });
  }

  private async performLogin(creds: Credentials, attempt = 1): Promise<boolean> {
    if (attempt > 3) {
      this.log('Login failed after 3 attempts.');
      return false;
    }

    this.log(`Login attempt ${attempt}...`);

    const snapshot = await this.browser.snapshot();
    const form = await this.detectLoginForm(snapshot);

    if (!form.hasLoginForm || !form.usernameSelector || !form.passwordSelector) {
      this.memory.addIssue({
        type: 'auth_required',
        message: 'Could not detect login form fields',
        timestamp: new Date().toISOString(),
      });
      return false;
    }

    // Fill username
    const userFilled = await this.safeFill(form.usernameSelector, creds.username, 'username field');
    if (!userFilled) return false;

    // Fill password
    if (creds.password) {
      const passFilled = await this.safeFill(form.passwordSelector, creds.password, 'password field');
      if (!passFilled) return false;
    }

    // Submit
    const preLoginUrl = this.browser.url();
    if (form.submitSelector) {
      await this.safeClick(form.submitSelector, 'login submit button');
    } else {
      await this.browser.pressKey('Enter');
    }

    await this.browser.waitForNavigation(8000);

    const postLoginUrl = this.browser.url();
    const success = await this.verifyLoginSuccess(preLoginUrl, postLoginUrl);

    if (success) {
      this.log('Login successful!');
      this.memory.setAuthenticated(true);
      return true;
    }

    this.log('Login failed, requesting new credentials...');
    const newCreds = await this.withPrompt('Retrying login...', async () => {
      console.log('\nLogin failed. Please try again.');
      return promptCredentials(creds.username);
    });
    return this.performLogin({ username: newCreds.username, password: newCreds.password }, attempt + 1);
  }

  private async detectLoginForm(snapshot: Awaited<ReturnType<typeof this.browser.snapshot>>) {
    const prompt = `Analyze this page and identify the login form selectors.

Page URL: ${snapshot.url}
ARIA Structure:
${snapshot.ariaSnapshot?.slice(0, 2000) || '(not available)'}

Forms found:
${JSON.stringify(snapshot.forms?.slice(0, 3) || [], null, 2)}

Return the exact selectors to use with Playwright. Prefer:
1. role=textbox[name="Email"] or role=textbox[name="Username"]
2. [type="email"], [type="text"], [name="email"], [name="username"]
3. #email, #username, .email-input

For submit button prefer:
1. role=button[name="Sign in"] or role=button[name="Login"]
2. button[type="submit"]
3. .login-btn`;

    try {
      return await this.llm.generateObject(prompt, LoginFormSchema, {
        system: 'Identify login form selectors. Use ARIA-first approach.',
        maxTokens: 400,
      });
    } catch {
      return {
        hasLoginForm: false,
        confidence: 0,
      };
    }
  }

  private async verifyLoginSuccess(preUrl: string, postUrl: string): Promise<boolean> {
    // URL changed — likely redirected after login
    if (preUrl !== postUrl) {
      const failureSignals = ['login', 'signin', 'error', 'invalid', 'failed'];
      const postUrlLower = postUrl.toLowerCase();
      if (!failureSignals.some(s => postUrlLower.includes(s))) {
        return true;
      }
    }

    // Check for error messages on page
    const snapshot = await this.browser.snapshot();
    const text = snapshot.text?.toLowerCase() ?? '';
    const errorSignals = [
      'invalid password',
      'wrong password',
      'invalid credentials',
      'login failed',
      'incorrect password',
      'user not found',
    ];

    if (errorSignals.some(s => text.includes(s))) {
      return false;
    }

    // Check for authenticated elements
    const successSignals = [
      'logout', 'log out', 'sign out', 'signout',
      'my account', 'dashboard', 'profile', 'welcome',
    ];
    return successSignals.some(s => text.includes(s));
  }
}
