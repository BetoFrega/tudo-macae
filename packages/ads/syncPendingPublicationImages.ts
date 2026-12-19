export class PendingPhotoConflict extends Error {
  constructor() {
    super("As fotos mudaram em outra sessão. Recarregue a página antes de salvar novamente.");
  }
}

export interface PendingPhoto {
  id: string;
  path: string;
  title?: string;
  description?: string;
  order: number;
}
