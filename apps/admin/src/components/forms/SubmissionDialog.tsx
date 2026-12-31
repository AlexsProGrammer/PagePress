import type { Submission } from '@pagepress/types';
import { api } from '@/api';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { t, dateLocale } from '@/i18n';

export function SubmissionDialog({ submission, onClose, onDelete }: {
  submission: Submission | null;
  onClose: () => void;
  onDelete?: (id: string) => void;
}) {
  return (
    <Dialog open={!!submission} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[80vh] overflow-y-auto">
        {submission && (
          <>
            <DialogHeader>
              <DialogTitle>{submission.formName}</DialogTitle>
              <DialogDescription>{new Date(submission.createdAt).toLocaleString(dateLocale)} {submission.page}</DialogDescription>
            </DialogHeader>
            {/* Text of a stranger: React shows it as text only */}
            <dl className="space-y-3 text-sm">
              {submission.data.map((item) => (
                <div key={item.name}>
                  <dt className="text-muted-foreground">{item.label}</dt>
                  <dd className="whitespace-pre-wrap break-words">
                    {typeof item.value === 'string'
                      ? item.value
                      : <a className="underline" href={api.forms.fileUrl(submission.id, item.name)} download>{item.value.originalName}</a>}
                  </dd>
                </div>
              ))}
            </dl>
            <DialogFooter>
              {onDelete && <Button variant="destructive" onClick={() => onDelete(submission.id)}>{t('Delete message')}</Button>}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
