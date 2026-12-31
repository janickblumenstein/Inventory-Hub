import { labelText, type LabelItem } from '../lib/labelText';

// Text eines Item-Etiketts für den Druck aus dem Browser
export default function LabelLines({ item }: { item: LabelItem }) {
  const { size, name, tags } = labelText(item);
  return (
    <>
      {size && <p className="text-xl font-black text-black leading-none mb-0.5">{size}</p>}
      {name && <p className="text-sm font-black tracking-tight text-black leading-tight break-words">{name}</p>}
      {tags.length > 0 && <p className="text-[9px] text-black mt-0.5">{tags.slice(0, 3).join(' · ')}</p>}
    </>
  );
}
