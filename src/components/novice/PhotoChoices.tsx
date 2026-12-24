import { RecoverableImage } from "@/components/RecoverableImage";
import type { PhotoChoice } from "@/lib/novice-photos";

export function PhotoChoices({ name, title, choices, value, onChange, family }: {
  name: string; title: string; choices: PhotoChoice[]; value: string; onChange: (id: string) => void; family?: boolean;
}) {
  return <fieldset>
    <legend className="mb-2">{title}</legend>
    <div className={family ? "nv-photo-choices nv-photo-families" : "nv-photo-choices"}>
      {choices.map((choice, index) => <div className="nv-photo-choice" key={choice.id} data-selected={value === choice.id}>
        <input className="sr-only" type="radio" id={`nv-${name}-${index}`} name={name} value={choice.id}
          checked={value === choice.id} onChange={() => onChange(choice.id)} />
        <label className="nv-photo-label" htmlFor={`nv-${name}-${index}`}>{choice.label}</label>
        {choice.photos?.length ? <div className="nv-photo-strip">{choice.photos.map((photo) => <div key={photo.id}>
          <div className="nv-photo-frame">{photo.src ? <RecoverableImage src={photo.src} alt={photo.label} className="h-full w-full object-contain" /> :
            <span className="nv-sub">暂无照片</span>}</div>
          {family ? <span className="nv-sub">{photo.label}</span> : null}
        </div>)}</div> : null}
      </div>)}
    </div>
  </fieldset>;
}
