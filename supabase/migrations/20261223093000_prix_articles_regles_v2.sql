-- Référentiel d'articles : corrections après premier rattachement (règles trop larges).

update public.prix_articles set motif = '(\m(heure|heures|horaire|taux)\M.*\m(main d oeuvre|monteur|electricien|chef d equipe|technicien|ouvrier|ingenieur|aide)\M|\m(monteur|electricien|chef d equipe|technicien|ouvrier|ingenieur)\M.*\m(heure|heures|horaire)\M)'
 where code = 'mo-heure';

update public.prix_articles set exclure = '^(la |le )?(pose|fourniture|remplacement)( et pose)?( d un| d une| de| du)? (luminaire|lanterne|projecteur)'
 where code = 'lum-appareillage';

update public.prix_articles set motif = '\m(canalisations?|collecteurs?|assainissement|pvc cr\d*|tuyaux?|avaloirs?|bouches? d egout|grilles? (avaloir|caniveau|d egout|plate|concave)|siphons?|gargouilles?|chemisage)\M'
 where code = 'vrd-assainissement';

update public.prix_articles set exclure = '\m(vegetale|plantations?|arbustes?|fleuris?|vivaces?)\M'
 where code = 'gc-massif';

update public.prix_articles set exclure = 'repose|fourniture|\mreseau\M|\msignal|tricolore|\mfeux\M|\mcables?\M'
 where code = 'dep-support';

update public.prix_articles set motif = '^(la |le )?(fourniture( et pose)?( d une| d un| de| des)? )?(prises?|redresseurs?|transformateurs?)\M'
 where code = 'ill-alim';

update public.prix_articles set motif = '(\mbornes? (lumineuses?|d eclairage|led)\M|\mbalises? (lumineuses?|led|a eclairage|d eclairage)\M)'
 where code = 'lum-borne';

update public.prix_articles set motif = '\m(irve|recharges?|wallbox|points? de charge|bornes? de charge)\M'
 where code = 'irve-borne';

select public.chiffrage_rattacher_articles();
