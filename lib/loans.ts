// Der Rückgabetag selbst zählt noch als pünktlich.
export function isOverdue(loan: { status?: string; expectedReturnDate?: string | null }): boolean {
  if (loan.status !== 'active' || !loan.expectedReturnDate) return false;
  return new Date(loan.expectedReturnDate.slice(0, 10) + 'T23:59:59').getTime() < Date.now();
}
