-- Records when the password was last changed; tokens issued before that moment
-- are rejected. Null for users who never changed it (current tokens stay valid).
ALTER TABLE "users" ADD COLUMN "password_changed_at" TIMESTAMP(3);
