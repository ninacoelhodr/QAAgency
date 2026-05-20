import type { WorkingMemory, ActionRecord, CurrentPage } from './types.js';

const MAX_RECENT_ACTIONS = 5;

export class WorkingMemoryStore {
  private state: WorkingMemory = {
    currentPage: null,
    currentAction: null,
    recentActions: [],
    pendingGoal: '',
  };

  setCurrentPage(page: CurrentPage): void {
    this.state.currentPage = page;
  }

  setCurrentAction(action: WorkingMemory['currentAction']): void {
    this.state.currentAction = action;
  }

  setPendingGoal(goal: string): void {
    this.state.pendingGoal = goal;
  }

  addAction(action: ActionRecord): void {
    this.state.recentActions.push(action);
    if (this.state.recentActions.length > MAX_RECENT_ACTIONS) {
      this.state.recentActions = this.state.recentActions.slice(-MAX_RECENT_ACTIONS);
    }
  }

  getState(): WorkingMemory {
    return { ...this.state };
  }

  format(): string {
    const { currentPage, currentAction, recentActions, pendingGoal } = this.state;
    const lines: string[] = ['=== WORKING MEMORY ==='];

    if (pendingGoal) {
      lines.push(`Goal: ${pendingGoal}`);
    }

    if (currentPage) {
      lines.push(`\nCurrent Page: ${currentPage.url}`);
      lines.push(`Title: ${currentPage.title}`);
      if (currentPage.ariaSnapshot) {
        const truncated = currentPage.ariaSnapshot.slice(0, 800);
        lines.push(`Structure:\n${truncated}${currentPage.ariaSnapshot.length > 800 ? '...' : ''}`);
      }
    }

    if (currentAction) {
      lines.push(`\nCurrent Action: ${currentAction.type} on ${currentAction.target} [${currentAction.status}]`);
    }

    if (recentActions.length > 0) {
      lines.push('\nRecent Actions:');
      recentActions.forEach(a => {
        const status = a.result === 'success' ? '✓' : a.result === 'failure' ? '✗' : '?';
        lines.push(`  ${status} ${a.type}${a.selector ? ` on "${a.selector}"` : ''}${a.observation ? ` → ${a.observation}` : ''}`);
      });
    }

    return lines.join('\n');
  }

  clear(): void {
    this.state.recentActions = [];
    this.state.currentAction = null;
  }
}
