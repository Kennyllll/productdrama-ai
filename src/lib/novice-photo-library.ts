import "server-only";
import fs from "node:fs";
import { listFamilies, portraitPath } from "./families-repo";
import { familyPhotoChoice, frameMember, scenePhotoChoices } from "./novice-photos";
import type { ShortVideo } from "./shorts";
import { scenePhotoTheme, THEMES, type Scene } from "./shorts-scenes";
import { getJob, jobFilePath } from "./shorts-repo";

const legacyNames: Record<string, string> = {
  living: "客厅", "xmas-living": "客厅", "kids-room": "儿童房", driveway: "车道 / 前院", park: "公园小路",
};

export function novicePhotoLibrary(scenes: Scene[], videos: ShortVideo[]) {
  const jobs = new Map<string, ReturnType<typeof getJob>>();
  const photoJob = (id: string) => {
    if (!jobs.has(id)) {
      const job = getJob(id);
      const file = job && jobFilePath(job);
      jobs.set(id, job?.status === "completed" && job.outputMime?.startsWith("image/") && file && fs.existsSync(file) ? job : null);
    }
    return jobs.get(id);
  };
  const rooms = new Map(scenes.map((scene) => [scene.name, scene.id]));
  const sceneFrames = new Map<string, string>();
  const familyFrames = new Map<string, string>();
  for (const video of videos) {
    for (const shot of video.shots) {
      const sceneId = shot.hook?.scene === "car" ? undefined
        : shot.scene?.id ?? (video.studioProductOnly ? undefined : rooms.get(legacyNames[video.room]));
      if (!shot.frameJobId || shot.frameCheck?.pass === false && shot.frameCheck.jobId === shot.frameJobId) continue;
      const job = photoJob(shot.frameJobId);
      if (job?.kind !== "frame" || job.videoId !== video.id || job.shotId !== shot.id) continue;
      const src = `/api/shorts/${job.id}`;
      const theme = scenePhotoTheme(job.input.prompt);
      const keyForScene = `${sceneId}/${theme}`;
      if (sceneId && theme && shot.frameCheck?.pass && shot.frameCheck.jobId === job.id && !sceneFrames.has(keyForScene))
        sceneFrames.set(keyForScene, src);
      const member = frameMember(video, shot);
      if (!member) continue;
      const key = `${member.familyId}/${member.memberId}`;
      if (!familyFrames.has(key)) familyFrames.set(key, src);
    }
  }
  return {
    scenes: scenePhotoChoices(scenes, (id, theme) => {
      const job = photoJob(id);
      return job?.kind === "scene" && scenePhotoTheme(job.input.prompt) === theme ? `/api/shorts/${id}` : undefined;
    }, (id, theme) => sceneFrames.get(`${id}/${theme}`), THEMES.filter((t) => t.mood).map((t) => t.id)),
    families: listFamilies().map((family) => familyPhotoChoice(family,
      (file) => /^[a-z0-9-]{1,80}\.(png|jpg|webp)$/.test(file) && fs.existsSync(portraitPath(family.id, { file })),
      (memberId) => familyFrames.get(`${family.id}/${memberId}`))),
  };
}
