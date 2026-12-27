import { SpriteIcon } from '../assets/SpriteIcon'

export function StarRating({ stars }: { stars: number }) {
  return <span className="star-rating" aria-hidden="true">
    {[0, 1, 2].map(index => <SpriteIcon key={index} id={index < stars ? 'ui-star-filled' : 'ui-star-empty'} />)}
  </span>
}
