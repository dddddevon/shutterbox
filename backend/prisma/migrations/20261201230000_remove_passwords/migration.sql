-- No sign-up or log-in: visitors act as seeded lab users, so passwords are gone.
ALTER TABLE "User" DROP COLUMN "passwordHash";
