import JoudyAdventureGame from '@/components/JoudyAdventureGame';
import { resolveCountdownEndMs } from '@/lib/countdown';

// Stamped once when this page is built, so the home-page countdown ends seven days after the
// update goes live instead of restarting for every visitor.
const COUNTDOWN_END_MS = resolveCountdownEndMs();

export default function HomePage() {
  return <JoudyAdventureGame countdownEndMs={COUNTDOWN_END_MS} />;
}
