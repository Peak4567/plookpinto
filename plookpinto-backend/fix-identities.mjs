import pg from 'pg';
import dotenv from 'dotenv';
dotenv.config();

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

await client.connect();

const admins = [
  { id: 'a0000000-0000-0000-0000-000000000002', email: 'araya@pinto.co.th' },
  { id: 'a0000000-0000-0000-0000-000000000003', email: 'nipha@pinto.co.th' },
  { id: 'a0000000-0000-0000-0000-000000000004', email: 'kitti@pinto.co.th' },
];

for (const a of admins) {
  await client.query(`
    UPDATE auth.users
    SET 
      is_super_admin = false,
      confirmation_token = '',
      recovery_token = '',
      email_change_token_new = '',
      email_change = '',
      email_confirmed_at = now()
    WHERE id = $1::uuid;
  `, [a.id]);

  await client.query(`DELETE FROM auth.identities WHERE user_id = $1::uuid;`, [a.id]);

  await client.query(`
    INSERT INTO auth.identities (
      id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at
    ) VALUES (
      gen_random_uuid(),
      $1::uuid,
      jsonb_build_object('sub', $1::text, 'email', $2::text, 'email_verified', true),
      'email',
      $1::text,
      now(),
      now(),
      now()
    );
  `, [a.id, a.email]);
  console.log(`Fixed identity for ${a.email}`);
}

await client.end();
console.log('All admin identities synced successfully!');
