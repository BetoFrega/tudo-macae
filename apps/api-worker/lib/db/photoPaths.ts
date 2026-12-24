import { createPhotoPathPolicy } from "@tudomacae/classifieds-photos/paths";
import { sha256 } from "../sha256";

export const photoPaths = createPhotoPathPolicy(async bytes => sha256(bytes));
