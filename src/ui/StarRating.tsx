import { imageUrl } from '../assets/manifest'

export function StarRating({ stars }: { stars: number }) {
  return <span className="star-rating" aria-hidden="true">
    {[0, 1, 2].map(index => <img key={index} src={imageUrl(index < stars ? 'ui-star-filled' : 'ui-star-empty')} alt="" draggable={false} />)}
  </span>
}
