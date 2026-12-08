import { DynamoDBDocumentClient, QueryCommand } from '@aws-sdk/lib-dynamodb';
import { GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export const leaguePrizePartition = 'COMMUNITY_GALLERY';
export const leaguePrizeKeyPrefix = 'LEAGUE_PRIZE#';
export const leaguePrizeIds = ['principiante', 'ascendente', 'maestro', 'elite'];
const photoPrefix = 'community-gallery/league-prizes';
const uuid = '[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}';
const photoPattern = new RegExp(`^${photoPrefix}/([a-z]+)/${uuid}\\.webp$`, 'i');

export const leaguePrizePhotoFolder = (leagueId: string) => `${photoPrefix}/${leagueId}`;

export function isLeaguePrizePhoto(path: unknown, leagueId: string): path is string {
  return typeof path === 'string' && photoPattern.exec(path)?.[1] === leagueId;
}

type Prize = { leagueId: string; revision: string; title: string; path: string };

export async function leaguePrizeView(s3: S3Client, bucket: string, prize: Prize) {
  const { leagueId, revision, title, path } = prize;
  if (!leaguePrizeIds.includes(leagueId) || !isLeaguePrizePhoto(path, leagueId)) return null;
  const imageUrl = await getSignedUrl(s3, new GetObjectCommand({ Bucket: bucket, Key: path }), { expiresIn: 3600 });
  return { leagueId, revision, title, imageUrl };
}

export async function loadLeaguePrizes(db: DynamoDBDocumentClient, tableName: string, s3: S3Client, bucket: string) {
  const result = await db.send(new QueryCommand({
    TableName: tableName,
    KeyConditionExpression: 'pk=:pk AND begins_with(sk,:prefix)',
    ExpressionAttributeValues: { ':pk': leaguePrizePartition, ':prefix': leaguePrizeKeyPrefix },
    ConsistentRead: true,
  }));
  const prizes = await Promise.all((result.Items || []).map((item) => leaguePrizeView(s3, bucket, item as Prize)));
  return prizes.filter((prize) => prize !== null);
}
