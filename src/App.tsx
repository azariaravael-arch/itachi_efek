import { useState } from 'react';
import { StudioStage } from './components/StudioStage';
import { SourceMode } from './types/vfx';

export default function App() {
  const [sourceMode, setSourceMode] = useState<SourceMode>('demo');

  return (
    <main className="min-h-screen w-full bg-[#09090B] text-zinc-100 flex items-center justify-center p-3 md:p-6">
      <div className="w-full max-w-[1280px]">
        <StudioStage sourceMode={sourceMode} onSourceModeChange={setSourceMode} />
      </div>
    </main>
  );
}
