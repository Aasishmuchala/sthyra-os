import { Link } from 'react-router';
import { Compass } from 'lucide-react';
import { EmptyState, Screen } from '../components';
import './NotFoundScreen.css';

export function NotFoundScreen() {
  return (
    <Screen id="not-found" state="ready" className="not-found">
      <EmptyState
        icon={Compass}
        title="Nothing lives at this address"
        text="The link may be old. Projects, the Library, the Hub and Settings are in the rail on the left."
        action={
          <Link className="text-link" to="/projects">
            Go to Projects
          </Link>
        }
      />
    </Screen>
  );
}
