import { useEffect, useState } from 'react';
import { ClassroomView } from './components/ClassroomView';
import { LandingView } from './components/LandingView';
import { PreJoinLobby } from './components/PreJoinLobby';
import type { MediaPreferences, SessionJoinConfig } from './types/classroom';

type AppStage = 'landing' | 'prejoin' | 'classroom';

function readInitialRoomCode(): string {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('sala') ?? params.get('room') ?? '';
  return code.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export default function App() {
  const [stage, setStage] = useState<AppStage>('landing');
  const [initialRoomCode, setInitialRoomCode] = useState<string>(() => readInitialRoomCode());
  const [sessionConfig, setSessionConfig] = useState<SessionJoinConfig | null>(null);
  const [mediaPrefs, setMediaPrefs] = useState<MediaPreferences | null>(null);
  const [initialStream, setInitialStream] = useState<MediaStream | null>(null);
  const [landingNotice, setLandingNotice] = useState<string | null>(null);

  useEffect(() => {
    const onPopState = () => {
      setInitialRoomCode(readInitialRoomCode());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  function handleEnterPreJoin(config: SessionJoinConfig) {
    setLandingNotice(null);
    setSessionConfig(config);
    setStage('prejoin');
  }

  function handleJoinClassroom(prefs: MediaPreferences, stream: MediaStream | null) {
    setMediaPrefs(prefs);
    setInitialStream(stream);
    setStage('classroom');
  }

  function handleExitToLanding(notice?: string) {
    setInitialStream(null);
    setMediaPrefs(null);
    setSessionConfig(null);
    setLandingNotice(notice ?? null);
    setStage('landing');
  }

  if (stage === 'prejoin' && sessionConfig) {
    return (
      <PreJoinLobby
        config={sessionConfig}
        onBack={() => handleExitToLanding()}
        onJoinClassroom={handleJoinClassroom}
      />
    );
  }

  if (stage === 'classroom' && sessionConfig && mediaPrefs) {
    return (
      <ClassroomView
        config={sessionConfig}
        initialPreferences={mediaPrefs}
        initialStream={initialStream}
        onExit={handleExitToLanding}
      />
    );
  }

  return (
    <LandingView
      initialRoomCode={initialRoomCode}
      notice={landingNotice}
      onEnterPreJoin={handleEnterPreJoin}
    />
  );
}
