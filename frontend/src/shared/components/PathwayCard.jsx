import './PathwayCard.css';

export function PathwayCard({ source, destination, badge }) {
  return (
    <li className="pathway-card">
      <div className="pathway-card__route">
        <span className="pathway-card__system">{source}</span>
        <span className="pathway-card__arrow" aria-hidden="true">
          &rarr;
        </span>
        <span className="pathway-card__system">{destination}</span>
      </div>
      {badge && <span className="pathway-card__badge">{badge}</span>}
    </li>
  );
}
