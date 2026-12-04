import { useState } from 'react';
import { deriveToken } from '../bootloader';
import Artwork from './Artwork';
import { createSeedRandom } from './seed';

const BATCH_SIZE = 128;
const FEATURES = ['Rarity', 'Ruleset', 'Shape', 'Grid Size', 'Skin', 'Visual'] as const;
type Feature = typeof FEATURES[number];
type Filters = Partial<Record<Feature, string>>;

function makeBatch() {
  return Array.from({ length: BATCH_SIZE }, () => {
    const hash = Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
      byte.toString(16).padStart(2, '0'),
    ).join('');
    const { features, skin } = deriveToken(createSeedRandom(hash));
    return { hash, features, background: skin.backgroundColor };
  });
}

function tally(batch: ReturnType<typeof makeBatch>, feature: Feature) {
  const counts = new Map<string, number>();
  for (const token of batch) {
    const value = token.features[feature];
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b));
}

export default function Sheet() {
  const [batch, setBatch] = useState(makeBatch);
  const [filters, setFilters] = useState<Filters>({});
  const shown = batch.filter(({ features }) =>
    FEATURES.every((feature) => !filters[feature] || features[feature] === filters[feature]),
  );

  function regenerate() {
    setBatch(makeBatch());
    setFilters({});
  }

  return (
    <main className="sheet">
      <header>
        <a href="./index.html">Conway’s Last Tower</a>
        <h1>Token contact sheet</h1>
        <div className="batch-controls">
          <button onClick={regenerate}>New batch</button>
        </div>
      </header>

      <div className="sheet-filters" aria-label="Feature filters">
        {FEATURES.map((feature) => {
          const scrollable = feature === 'Visual' || feature === 'Skin';
          return (
            <section key={feature}>
              <h2>{feature}</h2>
              <ul
                className={scrollable ? 'scrollable-options' : undefined}
                tabIndex={scrollable ? 0 : undefined}
                aria-label={scrollable ? `${feature} options` : undefined}
              >
                {tally(batch, feature).map(([value, count]) => {
                  const active = filters[feature] === value;
                  return (
                    <li key={value}>
                      <button
                        aria-pressed={active}
                        onClick={() => setFilters((current) => ({
                          ...current,
                          [feature]: current[feature] === value ? undefined : value,
                        }))}
                      >
                        <span>{value}</span>
                        <small>{count} · {Math.round(count / batch.length * 100)}%</small>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>

      <div className="sheet-results">
        <p role="status">Showing {shown.length} of {batch.length} tokens</p>
        <button disabled={!Object.values(filters).some(Boolean)} onClick={() => setFilters({})}>
          Clear filters
        </button>
      </div>

      <div className="sheet-gallery">
        {shown.map(({ hash, features, background }) => (
          <article className="token-card" key={hash}>
            <a href={`./index.html?s=${hash}`} target="_blank" rel="noreferrer">
              <Artwork hash={hash} background={background} />
            </a>
            <code className="token-seed">{hash.slice(0, 8)}</code>
            <dl>
              {FEATURES.map((feature) => (
                <div key={feature}><dt>{feature}</dt><dd>{features[feature]}</dd></div>
              ))}
            </dl>
            <a href={`./index.html?s=${hash}`} target="_blank" rel="noreferrer">Open token ↗</a>
          </article>
        ))}
      </div>
      {shown.length === 0 && <p>No tokens match the selected features.</p>}
    </main>
  );
}
