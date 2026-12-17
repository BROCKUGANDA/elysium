import { CompetitionView } from '@/components/CompetitionView';

export default async function ArenaDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompetitionView id={id} />;
}
