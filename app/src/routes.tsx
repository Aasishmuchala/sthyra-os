// The route table (C4) and the routes the smoke test mounts.

import { Navigate, Route, Routes } from 'react-router';
import { AppShell } from './shell/AppShell';
import { WorkspaceLayout } from './shell/WorkspaceLayout';
import { NotFoundScreen } from './shell/NotFoundScreen';
import { ProjectsScreen } from './screens/projects/ProjectsScreen';
import { ChatTab } from './screens/workspace/chat/ChatTab';
import { SceneTab } from './screens/workspace/scene/SceneTab';
import { ShotsTab } from './screens/workspace/shots/ShotsTab';
import { PicturesTab } from './screens/workspace/pictures/PicturesTab';
import { FilmTab } from './screens/workspace/film/FilmTab';
import { RenderTab } from './screens/workspace/render/RenderTab';
import { DeliveryTab } from './screens/workspace/delivery/DeliveryTab';
import { HistoryTab } from './screens/workspace/history/HistoryTab';
import { RulesTab } from './screens/workspace/rules/RulesTab';
import { LibraryScreen } from './screens/library/LibraryScreen';
import { WorkflowsScreen } from './screens/workflows/WorkflowsScreen';
import { WelcomeScreen } from './screens/welcome/WelcomeScreen';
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
          <Route path="scene" element={<SceneTab />} />
          <Route path="shots" element={<ShotsTab />} />
          <Route path="pictures" element={<PicturesTab />} />
          <Route path="film" element={<FilmTab />} />
          <Route path="render" element={<RenderTab />} />
          <Route path="delivery" element={<DeliveryTab />} />
          <Route path="history" element={<HistoryTab />} />
          <Route path="rules" element={<RulesTab />} />
        </Route>
        <Route path="library" element={<LibraryScreen />} />
        <Route path="workflows" element={<WorkflowsScreen />} />
        <Route path="welcome" element={<WelcomeScreen />} />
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
  { path: '/library?view=folders', screen: 'library' },
  { path: '/welcome', screen: 'welcome' },
  { path: '/workflows', screen: 'workflows' },
  { path: '/projects/veranza/scene', screen: 'scene' },
  { path: '/projects/veranza/scene?view=files', screen: 'scene' },
  { path: '/projects/veranza/scene?view=versions', screen: 'scene' },
  { path: '/projects/veranza/scene?view=recovery', screen: 'scene' },
  { path: '/projects/veranza/scene?view=set-aside', screen: 'scene' },
  { path: '/projects/veranza/scene?view=drawings', screen: 'scene' },
  { path: '/projects/veranza/film', screen: 'film' },
  { path: '/projects/veranza/delivery', screen: 'delivery' },
  { path: '/projects/cedar/scene', screen: 'scene' },
  { path: '/hub', screen: 'hub' },
  { path: '/settings', screen: 'settings' },
  { path: '/kit', screen: 'kit' },
  // The rest of the capture list (scripts/capture-routes.txt) that the sample seed reaches with no switch.
  { path: '/welcome?step=key', screen: 'welcome' },
  { path: '/projects?show=archived', screen: 'projects' },
  { path: '/projects/veranza/chat?project=settings', screen: 'chat' },
  { path: '/projects/veranza/chat?max=attach', screen: 'chat' },
  { path: '/projects/cedar/chat?max=attach', screen: 'chat' },
  { path: '/projects/alder/chat', screen: 'chat' },
  { path: '/projects/veranza/chat?change=chg-0128', screen: 'chat' },
  { path: '/projects/veranza/chat?change=chg-0122', screen: 'chat' },
  { path: '/projects/veranza/chat?change=chg-0130', screen: 'chat' },
  { path: '/projects/veranza/chat?requests=1', screen: 'chat' },
  { path: '/projects/veranza/chat?proposal=prop-veranza-c03', screen: 'chat' },
  { path: '/projects/veranza/scene?check=pre-render', screen: 'scene' },
  { path: '/projects/veranza/scene?check=standards', screen: 'scene' },
  { path: '/projects/veranza/scene?view=versions&from=ver-veranza-11&to=ver-veranza-12', screen: 'scene' },
  { path: '/projects/veranza/scene?view=recovery&restore=rp-0073', screen: 'scene' },
  { path: '/projects/alder/scene', screen: 'scene' },
  { path: '/projects/veranza/rules?locked-set=edit', screen: 'rules' },
  { path: '/projects/veranza/shots?notes=intake', screen: 'shots' },
  { path: '/projects/veranza/shots?set=consistency', screen: 'shots' },
  { path: '/projects/veranza/shots?shot=shot-vz-c03', screen: 'shots' },
  { path: '/projects/birchfield/shots', screen: 'shots' },
  { path: '/projects/veranza/pictures?make=new', screen: 'pictures' },
  { path: '/projects/veranza/pictures?picture=pic-vz-08', screen: 'pictures' },
  { path: '/projects/veranza/film?clip=clip-vz-03', screen: 'film' },
  { path: '/projects/birchfield/film', screen: 'film' },
  { path: '/projects/cedar/film', screen: 'film' },
  { path: '/projects/veranza/render?submit=1', screen: 'render' },
  { path: '/projects/veranza/render?job=job-0439', screen: 'render' },
  { path: '/projects/veranza/render?outputs=C01', screen: 'render' },
  { path: '/projects/cedar/render', screen: 'render' },
  { path: '/projects/cedar/delivery', screen: 'delivery' },
  { path: '/projects/birchfield/delivery', screen: 'delivery' },
  { path: '/library?view=sources', screen: 'library' },
  { path: '/library?view=sources&source=polyhaven', screen: 'library' },
  { path: '/library?view=sources&source=sketchfab', screen: 'library' },
  { path: '/library?view=sources&source=poliigon', screen: 'library' },
  { path: '/library?view=sources&file=by-hand', screen: 'library' },
  { path: '/library?view=holding', screen: 'library' },
  { path: '/library?view=holding&holding=hold-01', screen: 'library' },
  { path: '/library?item=lib-m04', screen: 'library' },
  { path: '/library?item=lib-a08', screen: 'library' },
  { path: '/library?picture=1', screen: 'library' },
  { path: '/hub?extension=maxslim', screen: 'hub' },
  { path: '/hub?connector=higgsfield', screen: 'hub' },
  { path: '/hub?connector=poliigon', screen: 'hub' },
  { path: '/hub?connector=runway', screen: 'hub' },
  { path: '/hub?sdk=1', screen: 'hub' },
  { path: '/workflows?new=1', screen: 'workflows' },
  { path: '/workflows?workflow=wf-tidy-scene', screen: 'workflows' },
  { path: '/workflows?run=wfrun-0001', screen: 'workflows' },
  { path: '/settings?key=key-runway', screen: 'settings' },
  { path: '/settings?role=material', screen: 'settings' },
];
