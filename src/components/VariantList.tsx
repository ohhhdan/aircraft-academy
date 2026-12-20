import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { getVariantGroup } from '../utils/variants';

export function VariantList({ aircraftId }: { aircraftId: string }) {
  const { endExercise } = useApp();
  const group = getVariantGroup(aircraftId);
  if (!group) return null;

  return (
    <section id="variants" className="variants">
      <div className="variants-head">
        <h3>{group.title}: variants</h3>
        <Link className="btn btn-primary" to={`/spotter?mode=hard&family=${group.id}`} onClick={endExercise}>
          Test me on these
        </Link>
      </div>
      <div className="variants-grid">
        {group.variants.map((v) => (
          <figure key={v.name} className="variant-card">
            <img src={v.image} alt={`${v.name} side view`} loading="lazy" />
            <figcaption>
              <strong>{v.name}</strong>
              <span>{v.tell}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
