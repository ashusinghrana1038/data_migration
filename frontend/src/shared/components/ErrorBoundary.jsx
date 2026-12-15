import { Component } from 'react';

export class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected rendering error.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="wp-page">
          <section className="wp-card">
            <h2 className="wp-card-title" style={{ color: 'var(--color-error)' }}>
              Something went wrong rendering this view
            </h2>
            <p className="wp-card-subtitle" style={{ marginTop: 6, marginBottom: 14 }}>
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              className="wp-btn wp-btn--primary"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
            >
              Retry view
            </button>
          </section>
        </div>
      );
    }
    return this.props.children;
  }
}
