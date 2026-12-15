import nagarroLogo from '../../assets/images/Nagarro_logo.png';
import { APP_CONFIG } from '../../constants/appConfig';
import './BrandLogo.css';

export function BrandLogo({
  name = APP_CONFIG.brandName,
  tagline = APP_CONFIG.brandTagline,
}) {
  return (
    <div className="brand-logo">
      <div className="brand-logo__mark" aria-hidden="true">
        <img
          src={nagarroLogo}
          alt=""
          className="brand-logo__image"
        />
      </div>
      <div className="brand-logo__text">
        <span className="brand-logo__name">{name}</span>
        {tagline && <span className="brand-logo__tagline">{tagline}</span>}
      </div>
    </div>
  );
}
