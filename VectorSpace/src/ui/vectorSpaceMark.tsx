/**
 * @file        vectorSpaceMark.tsx
 * @brief       The VectorSpace logo mark (the V person), full colour, for light backgrounds.
 */
import markUrl from "../assets/vectorspace-mark.svg";

export function VectorSpaceMark({ size = 28 }: { size?: number }) {
  // decorative: every place that shows it also shows the name "VectorSpace" or a "Back to home" title
  return <img src={markUrl} alt="" width={size} height={size} draggable={false} />;
}
