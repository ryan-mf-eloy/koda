import { ListChecks, SquarePlus } from 'lucide-react';
import type { FeatureManifest } from '@/shared/feature';
import en from './i18n/en.json';
import ptBR from './i18n/pt-BR.json';
import { routes } from './routes';
import { useTasksView } from './store/view-store';

export const tasksFeature: FeatureManifest = {
  id: 'tasks',
  routes: routes,
  locales: { en, 'pt-BR': ptBR },
  commands: [
    {
      id: 'tasks.go',
      titleKey: 'commands.go',
      group: 'navigation',
      icon: ListChecks,
      keywords: ['board', 'kanban', 'todo', 'tarefas'],
      run: ({ navigate }) => navigate('/tasks'),
    },
    {
      id: 'tasks.new',
      titleKey: 'commands.new',
      group: 'create',
      icon: SquarePlus,
      keywords: ['task', 'todo', 'issue', 'tarefa'],
      run: ({ navigate }) => {
        navigate('/tasks');
        useTasksView.getState().setNewTaskOpen(true);
      },
    },
  ],
};
