import { Sheet } from './controls';

export function SupportSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet open onClose={onClose} title="О проекте NEMFIL MUSIC">
      <div className="support">
        <p className="support-text">
          NEMFIL MUSIC — музыкальный плеер на основе открытого проекта Sonara 2.0.2.
          Сведения об исходном проекте и лицензии доступны в документации.
        </p>
      </div>
    </Sheet>
  );
}
