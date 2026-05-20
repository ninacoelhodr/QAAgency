import { Command } from 'commander';
import chalk from 'chalk';
import inquirer from 'inquirer';
import { saveLocalConfig, saveApiKeyForProvider } from '../../config/manager.js';
import { promptApiKey } from '../prompts.js';
import { MODELS, PROVIDER_LABELS, modelsForProvider } from '../../llm/models.js';
import type { LLMProvider } from '../../types/config.js';

export function registerInitCommand(program: Command): void {
  program
    .command('init')
    .description('Initialize QAAgency in the current project directory')
    .action(async () => {
      console.log(chalk.bold('\nQAAgency - Project Initialization\n'));

      // Step 1: choose provider
      const { provider } = await inquirer.prompt<{ provider: LLMProvider }>([
        {
          type: 'list',
          name: 'provider',
          message: 'Select your LLM provider:',
          choices: Object.entries(PROVIDER_LABELS).map(([value, name]) => ({ name, value })),
        },
      ]);

      // Step 2: choose model for that provider
      const providerModels = modelsForProvider(provider);
      const { model } = await inquirer.prompt<{ model: string }>([
        {
          type: 'list',
          name: 'model',
          message: `Select model (${PROVIDER_LABELS[provider]}):`,
          choices: providerModels.map(m => ({
            name: `${m.name}  ${chalk.dim('— ' + m.description)}`,
            value: m.value,
          })),
        },
      ]);

      // Step 3: API key
      const apiKey = await promptApiKey(PROVIDER_LABELS[provider]);

      // Step 4: output dir
      const { outputDir } = await inquirer.prompt<{ outputDir: string }>([
        {
          type: 'input',
          name: 'outputDir',
          message: 'Output directory for generated tests:',
          default: './tests',
        },
      ]);

      saveLocalConfig({
        llm: { provider, model, apiKey: '' },
        output: { directory: outputDir, format: 'playwright' },
      });
      saveApiKeyForProvider(provider, apiKey);

      console.log(chalk.green('\n✓ Created .qa-agency.json'));
      console.log(`  Provider : ${PROVIDER_LABELS[provider]}`);
      console.log(`  Model    : ${model}`);
      console.log(`  Output   : ${outputDir}`);
      console.log(chalk.yellow('\nNote: .qa-agency.json contains your API key — add it to .gitignore'));
      console.log('\nRun: ' + chalk.bold('qa-agency test <url>'));
    });
}
