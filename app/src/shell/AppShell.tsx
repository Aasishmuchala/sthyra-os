import { Outlet } from 'react-router';
import { Sidebar } from './Sidebar';
import { TopBar } from './TopBar';
import { FirstRunGate } from '../screens/welcome/FirstRunGate';
import './AppShell.css';

/** The frame: the sidebar rail on the left, the top bar across the rest, routed content below it. */
export function AppShell() {
  return (
    <div className="app-shell">
      <Sidebar />
      <div className="app-shell__main">
        <TopBar />
        <div className="app-shell__content">
          <FirstRunGate>
            <Outlet />
          </FirstRunGate>
        </div>
      </div>
    </div>
  );
}
