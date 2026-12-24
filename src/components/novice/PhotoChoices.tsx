import { PhotoTile } from "./PhotoTile";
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
        <label className="nv-photo-label" htmlFor={`nv-${name}-${index}`}>{choice.label}
          {choice.photos?.length ? <span className="nv-photo-status" aria-hidden="true">{value === choice.id ? "已选" : family ? "选这个家庭" : "选择"}</span> : null}
        </label>
        {choice.photos?.length ? <div className="nv-photo-strip">{choice.photos.map((photo) => <div key={photo.id} className="min-w-0">
          <PhotoTile src={photo.src} label={photo.label} eager={index <= (family ? 1 : 3)} />
          {family ? <span className="nv-sub">{photo.label}</span> : null}
        </div>)}</div> : null}
      </div>)}
    </div>
  </fieldset>;
}
