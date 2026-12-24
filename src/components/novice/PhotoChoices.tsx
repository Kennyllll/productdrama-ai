import { PhotoTile } from "./PhotoTile";
import type { PhotoChoice } from "@/lib/novice-photos";

export function PhotoChoices({ name, title, choices, value, onChange, family }: {
  name: string; title: string; choices: PhotoChoice[]; value: string; onChange: (id: string) => void; family?: boolean;
}) {
  return <fieldset>
    <legend className="mb-2">{title}</legend>
    <div className={`nv-photo-choices${family ? " nv-photo-families" : ""}${name === "scene" ? " nv-photo-scenes" : ""}`}>
      {choices.map((choice, index) => {
        const selected = value === choice.id || Boolean(choice.aliases?.includes(value));
        return <div className="nv-photo-choice" key={choice.id} data-selected={selected}>
          <input className="sr-only" type="radio" id={`nv-${name}-${index}`} name={name} value={choice.id}
            checked={selected} onChange={() => onChange(choice.id)} />
          <label className="nv-photo-label" htmlFor={`nv-${name}-${index}`} title={choice.label}>
            <span className="nv-photo-name">{choice.label}</span>
            {choice.photos?.length ? <span className="nv-photo-status" aria-hidden="true">{selected ? "已选" : family ? "选这个家庭" : "选择"}</span> : null}
          </label>
          {choice.photos?.length ? <div className="nv-photo-strip">{choice.photos.map((photo) => <div key={photo.id} className="min-w-0">
            <PhotoTile src={photo.src} label={photo.label} eager={index <= (family ? 1 : 3)} iconOnly={name === "scene"} />
            {family ? <span className="nv-sub">{photo.label}</span> : null}
            {photo.note ? <span className="nv-photo-note">{photo.note}</span> : null}
          </div>)}</div> : null}
        </div>;
      })}
    </div>
  </fieldset>;
}
