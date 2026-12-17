import { CompetitionView } from '@/components/CompetitionView';

export default async function SpectateDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <CompetitionView id={id} spectator initialTab="spectate" />;
}
