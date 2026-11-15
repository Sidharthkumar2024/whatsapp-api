import { prisma } from "@nexaflow/db";
import { COMMERCE_STARTER_PROVIDERS, getCommerceStarterCatalog } from "@nexaflow/shared";

const commerceTemplates = COMMERCE_STARTER_PROVIDERS.flatMap(provider =>
  getCommerceStarterCatalog(provider).flatMap(item => {
    if (item.kind !== "chatbot") return [];
    const { name, trigger, triggerKeywords, nodes } = item.draft;
    const unboundNodes = nodes.map(node => node.type === "SEND_TEMPLATE"
      ? { ...node, config: { ...node.config, templateName: "" } }
      : node);
    return [{
      id: item.id,
      slug: item.id,
      name,
      description: item.description,
      industry: "ecommerce",
      isPublic: true,
      definition: JSON.stringify({ nodes: unboundNodes, starterTrigger: { trigger, triggerKeywords } }),
    }];
  }),
);

export async function findPublicFlowTemplate(slug: string) {
  const saved = await prisma.flowTemplate.findFirst({ where: { slug, isPublic: true } });
  return saved ?? commerceTemplates.find(template => template.slug === slug);
}

export async function listPublicFlowTemplates() {
  const saved = await prisma.flowTemplate.findMany({
    where: { isPublic: true },
    select: { id: true, slug: true, name: true, industry: true, description: true, createdAt: true },
  });
  const slugs = new Set(saved.map(template => template.slug));
  return [...saved, ...commerceTemplates.filter(template => !slugs.has(template.slug)).map(({ id, slug, name, industry, description }) => ({
    id, slug, name, industry, description, createdAt: null,
  }))].sort((a, b) => a.industry.localeCompare(b.industry) || a.name.localeCompare(b.name) || a.slug.localeCompare(b.slug));
}
