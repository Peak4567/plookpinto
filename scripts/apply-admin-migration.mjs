import pg from 'pg';
import dotenv from 'dotenv';
import fs from 'fs';
dotenv.config({ path: 'plookpinto-backend/.env' });

const client = new pg.Client({
  connectionString: process.env.DATABASE_URL,
  ssl: { rejectUnauthorized: false }
});

async function main() {
  await client.connect();
  console.log('Connected to Supabase PostgreSQL!');

  // Check columns of public.users
  const userCols = await client.query(`
    SELECT column_name, data_type 
    FROM information_schema.columns 
    WHERE table_name = 'users' AND table_schema = 'public';
  `);
  console.log('public.users columns:', userCols.rows.map(r => r.column_name));

  // Run migration 20261026000100_pinto_agri_hub_admin_schema.sql
  console.log('Applying migration 20261026000100_pinto_agri_hub_admin_schema.sql...');
  const migrationSql = fs.readFileSync('supabase/migrations/20261026000100_pinto_agri_hub_admin_schema.sql', 'utf8');
  await client.query(migrationSql);
  console.log('Migration applied successfully!');

  // Run seed_super_admin.sql
  console.log('Applying supabase/seed_super_admin.sql...');
  const seedSql = fs.readFileSync('supabase/seed_super_admin.sql', 'utf8');
  await client.query(seedSql);
  console.log('Super Admin seeded successfully!');

  // Verify created user
  const authUser = await client.query(`SELECT id, email, role, aud FROM auth.users WHERE email = 'thanakorn@pinto.co.th';`);
  console.log('Verified auth user:', authUser.rows);

  const publicUser = await client.query(`SELECT id, username, level, email, admin_role_id FROM public.users WHERE email = 'thanakorn@pinto.co.th';`);
  console.log('Verified public user:', publicUser.rows);

  await client.end();
}

main().catch(err => {
  console.error('Migration/Seed Error:', err);
  process.exit(1);
});
