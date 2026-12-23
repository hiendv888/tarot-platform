// Implements: FR-CONT-003, FR-CONT-004 — /privacy: dữ liệu lưu theo trình duyệt (cookie HttpOnly tarot_sid),
// gửi OpenAI để luận giải, không dùng để định danh, cách xoá từng reading hoặc toàn bộ (R5). Prerender tĩnh.
import type { Metadata } from "next";
import { BulletList, ContentPage, ContentSection } from "@/components/content/content-page";
import { ButtonLink } from "@/components/ui/button";
import { privacyPage } from "@/lib/i18n/pages";
import { pageMetadata } from "@/lib/seo";

export const ensureStatic = "navigation";

export const metadata: Metadata = pageMetadata({
  title: privacyPage.meta.title,
  description: privacyPage.meta.description,
  path: "/privacy",
});

export default function PrivacyPage() {
  const { noAccount, stored, openai, notIdentify, access, delete: deletion } = privacyPage.sections;
  return (
    <ContentPage title={privacyPage.title} lead={privacyPage.lead}>
      <ContentSection id="no-account-title" title={noAccount.title}>
        {noAccount.body.map((paragraph) => (
          <p key={paragraph} className="text-text-muted">
            {paragraph}
          </p>
        ))}
      </ContentSection>

      <ContentSection id="stored-title" title={stored.title}>
        <BulletList items={stored.items} />
        <p className="text-text-muted">{stored.note}</p>
        <p className="text-text-muted">{stored.technical}</p>
      </ContentSection>

      <ContentSection id="openai-title" title={openai.title}>
        {openai.body.map((paragraph) => (
          <p key={paragraph} className="text-text-muted">
            {paragraph}
          </p>
        ))}
      </ContentSection>

      <ContentSection id="not-identify-title" title={notIdentify.title}>
        <p className="text-text-muted">{notIdentify.body}</p>
      </ContentSection>

      <ContentSection id="access-title" title={access.title}>
        <p className="text-text-muted">{access.body}</p>
      </ContentSection>

      <ContentSection id="delete-title" title={deletion.title}>
        <BulletList items={[deletion.one, deletion.all]} />
        <p className="text-text-muted">{deletion.permanent}</p>
        <div>
          <ButtonLink href="/history" variant="secondary">
            {deletion.historyLink}
          </ButtonLink>
        </div>
      </ContentSection>
    </ContentPage>
  );
}
