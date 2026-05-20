import inquirer from 'inquirer';

export async function promptCredentials(username?: string): Promise<{ username: string; password: string }> {
  const answers = await inquirer.prompt([
    ...(username
      ? []
      : [
          {
            type: 'input',
            name: 'username',
            message: 'Username / Email:',
            validate: (v: string) => v.trim().length > 0 || 'Username is required',
          },
        ]),
    {
      type: 'password',
      name: 'password',
      message: 'Password:',
      mask: '*',
      validate: (v: string) => v.trim().length > 0 || 'Password is required',
    },
  ]);

  return {
    username: username ?? (answers.username as string),
    password: answers.password as string,
  };
}

export async function confirmPlan(summary: string): Promise<boolean> {
  console.log('\n' + summary + '\n');
  const { confirmed } = await inquirer.prompt([
    {
      type: 'confirm',
      name: 'confirmed',
      message: 'Generate tests based on this plan?',
      default: true,
    },
  ]);
  return confirmed as boolean;
}

export async function promptApiKey(provider: string): Promise<string> {
  const { apiKey } = await inquirer.prompt([
    {
      type: 'password',
      name: 'apiKey',
      message: `Enter your ${provider} API key:`,
      mask: '*',
      validate: (v: string) => v.trim().length > 0 || 'API key is required',
    },
  ]);
  return apiKey as string;
}

export async function selectFeatures(): Promise<{ accessibility: boolean; performance: boolean }> {
  const { features } = await inquirer.prompt([
    {
      type: 'checkbox',
      name: 'features',
      message: 'Select additional test types to generate:',
      choices: [
        { name: 'Accessibility tests (WCAG / axe-core)', value: 'accessibility' },
        { name: 'Performance tests (Web Vitals / Lighthouse)', value: 'performance' },
      ],
    },
  ]);
  const f = features as string[];
  return {
    accessibility: f.includes('accessibility'),
    performance: f.includes('performance'),
  };
}
