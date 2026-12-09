// The route table (C4) and the routes the smoke test mounts.

import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './shell/AppShell';
import { WorkspaceLayout } from './shell/WorkspaceLayout';
import { NotFoundScreen } from './shell/NotFoundScreen';
import { ProjectsScreen } from './screens/projects/ProjectsScreen';
import { ChatTab } from './screens/workspace/chat/ChatTab';
import { ShotsTab } from './screens/workspace/shots/ShotsTab';
import { PicturesTab } from './screens/workspace/pictures/PicturesTab';
import { RenderTab } from './screens/workspace/render/RenderTab';
import { HistoryTab } from './screens/workspace/history/HistoryTab';
import { RulesTab } from './screens/workspace/rules/RulesTab';
import { LibraryScreen } from './screens/library/LibraryScreen';
import { HubScreen } from './screens/hub/HubScreen';
import { SettingsScreen } from './screens/settings/SettingsScreen';
import { KitScreen } from './screens/kit/KitScreen';

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<AppShell />}>
        <Route index element={<Navigate to="/projects" replace />} />
        <Route path="projects" element={<ProjectsScreen />} />
        <Route path="projects/:projectId" element={<WorkspaceLayout />}>
          <Route index element={<Navigate to="chat" replace />} />
          <Route path="chat" element={<ChatTab />} />
          <Route path="shots" element={<ShotsTab />} />
          <Route path="pictures" element={<PicturesTab />} />
          <Route path="render" element={<RenderTab />} />
          <Route path="history" element={<HistoryTab />} />
          <Route path="rules" element={<RulesTab />} />
        </Route>
        <Route path="library" element={<LibraryScreen />} />
        <Route path="hub" element={<HubScreen />} />
        <Route path="settings" element={<SettingsScreen />} />
        <Route path="kit" element={<KitScreen />} />
        <Route path="*" element={<NotFoundScreen />} />
      </Route>
    </Routes>
  );
}

/** Every route the smoke test mounts, with the data-screen it must reach. */
export const SMOKE_ROUTES: { path: string; screen: string }[] = [
  { path: '/projects', screen: 'projects' },
  { path: '/projects/veranza/chat', screen: 'chat' },
  { path: '/projects/veranza/chat?change=chg-0147', screen: 'chat' },
  { path: '/projects/alder/chat?change=chg-0061', screen: 'chat' },
  { path: '/projects/veranza/shots', screen: 'shots' },
  { path: '/projects/veranza/pictures', screen: 'pictures' },
  { path: '/projects/veranza/render', screen: 'render' },
  { path: '/projects/veranza/history', screen: 'history' },
  { path: '/projects/veranza/rules', screen: 'rules' },
  { path: '/projects/birchfield/chat', screen: 'chat' },
  { path: '/projects/birchfield/pictures', screen: 'pictures' },
  { path: '/projects/cedar/chat', screen: 'chat' },
  { path: '/library', screen: 'library' },
  { path: '/hub', screen: 'hub' },
  { path: '/settings', screen: 'settings' },
  { path: '/kit', screen: 'kit' },
];
