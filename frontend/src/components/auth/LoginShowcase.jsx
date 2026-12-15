import { AUTH_COPY } from '../../constants/appConfig';
import { SUPPORTED_PATHWAYS } from '../../constants/pathways';
import { PathwayCard } from '../../shared/components/PathwayCard';
import './LoginShowcase.css';

export function LoginShowcase() {
  return (
    <div className="login-showcase">
      <p className="login-showcase__eyebrow">{AUTH_COPY.showcaseEyebrow}</p>
      <h2 className="login-showcase__heading">{AUTH_COPY.showcaseHeading}</h2>

      <ul
        className="login-showcase__pathways"
        aria-label="Supported migration pathways"
      >
        {SUPPORTED_PATHWAYS.map((pathway) => (
          <PathwayCard
            key={pathway.id}
            source={pathway.source}
            destination={pathway.destination}
            badge={pathway.badge}
          />
        ))}
      </ul>
    </div>
  );
}
