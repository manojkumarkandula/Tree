import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import './index.css';
import { AppProvider } from './store';
import { AppShell } from './components/AppShell';
import { Home } from './pages/Home';
import { PersonPage } from './pages/PersonPage';
import { FinderPage } from './pages/Finder';
import { TimelinePage } from './pages/Timeline';
import { StatsPage } from './pages/Stats';
import { SearchPage } from './pages/Search';
import { LoginPage, SetupPage } from './pages/Auth';
import { AdminPage } from './pages/Admin';
import { EditPersonPage } from './pages/EditPerson';
import { UsersPage } from './pages/Users';
import { SettingsPage } from './pages/Settings';
import { SyncPage } from './pages/Sync';
import { Empty } from './components/ui';

function App() {
  return (
    <Routes>
      <Route path="/" element={<AppShell immersive><Home /></AppShell>} />
      <Route path="/tree" element={<AppShell immersive><Home /></AppShell>} />
      <Route path="*" element={
        <AppShell>
          <Routes>
            <Route path="/person/:id" element={<PersonPage />} />
            <Route path="/finder" element={<FinderPage />} />
            <Route path="/timeline" element={<TimelinePage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="/search" element={<SearchPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/setup" element={<SetupPage />} />
            <Route path="/admin" element={<AdminPage />} />
            <Route path="/admin/users" element={<UsersPage />} />
            <Route path="/edit/:id" element={<EditPersonPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/sync" element={<SyncPage />} />
            <Route path="*" element={<Empty title="Page not found" />} />
          </Routes>
        </AppShell>
      } />
    </Routes>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <AppProvider><App /></AppProvider>
    </BrowserRouter>
  </StrictMode>,
);
