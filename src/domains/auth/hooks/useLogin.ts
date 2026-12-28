import routes from "@/constantes/routes";
import { LoginMediatorFactory } from "@/factories/LoginMediatorFactory";
import { AuthServiceFactory } from "../services/AuthServiceFactory";
import { auth } from '@/firebase/auth';
import { signOut } from 'firebase/auth';
import { ADMIN_ACCOUNT_DISABLED } from '../admin-deactivation';
import { MemberLoginFormData, memberLoginSchema } from "@/schemas/login.schema";
import { ADMIN_ROLES } from '@/types/types';
import { zodResolver } from "@hookform/resolvers/zod";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { FieldErrors, useForm } from "react-hook-form";
import { toast } from "sonner";

/**
 * Hook pour gérer la connexion d'un membre
 * 
 * @returns Le formulaire, le médiateur, et les handlers de soumission
 */
export const useLogin = () => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const form = useForm<MemberLoginFormData>({
    resolver: zodResolver(memberLoginSchema),
    defaultValues: {
      matricule: '',
      email: '',
      password: '',
    },
  });
  const mediator = LoginMediatorFactory.create(form);

  const onInvalid = (_errors: FieldErrors<MemberLoginFormData>) => {
    toast.error("Connexion échouée", {
      description: "Corrigez les erreurs du formulaire avant de soumettre.",
      duration: 3000
    });
  };

  const onSubmit = async (data: MemberLoginFormData) => {
    // Validation supplémentaire (déjà fait par Zod, mais on double-vérifie)
    const userData = memberLoginSchema.safeParse(data);
    if (!userData.success) {
      toast.error("Connexion échouée", {
        description: "Corrigez les erreurs du formulaire avant de soumettre.",
        duration: 3000
      });
      return;
    }

    const loginService = AuthServiceFactory.getLoginService();
    
    try {
      const idToken = await loginService.signIn(userData);

      // Créer une session server-side (cookie HttpOnly) à partir de l'ID token
      const sessionResp = await fetch('/api/auth/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      })
      if (!sessionResp.ok) {
        const body = await sessionResp.json().catch(() => null)
        if (body?.error === ADMIN_ACCOUNT_DISABLED) {
          await signOut(auth).catch(() => undefined)
          throw new Error(ADMIN_ACCOUNT_DISABLED)
        }
        throw new Error('SESSION_CREATE_FAILED')
      }

      toast.success('Connexion réussie !', {
        description: 'Bienvenue dans votre espace membre',
        style: {
          background: "#10b981",
          color: "white",
          border: "none"
        },
        duration: 2000
      });

      // Vérifier le rôle et rediriger
      // Attendre que l'utilisateur soit chargé dans auth
      await auth.currentUser?.reload();
      
      // Récupérer les custom claims
      const idTokenResult = await auth.currentUser?.getIdTokenResult();
      const role = idTokenResult?.claims?.role as string || '';
      const isAdmin = role && ADMIN_ROLES.includes(role as any);
      
      // Nouveau compte dans cet onglet : rien de ce qu'a chargé le compte
      // précédent (session expirée sans déconnexion) ne doit rester affiché.
      queryClient.clear();
      router.push(isAdmin ? routes.admin.dashboard : routes.member.home);

    } catch (error: any) {
      console.error('Erreur de connexion:', error);

      let errorMessage = "Une erreur est survenue";
      let errorDescription = "Vérifiez vos informations et réessayez.";

      // Gestion des erreurs métier
      if (error.message === 'USER_NOT_FOUND') {
        errorMessage = "Matricule incorrect";
        errorDescription = "Ce matricule n'existe pas dans notre base de données.";
      } else if (error.message === 'MATRICULE_EMAIL_MISMATCH') {
        errorMessage = "Matricule et email ne correspondent pas";
        errorDescription = "Le matricule saisi ne correspond pas à l'email utilisé.";
      } else if (error.message === 'WRONG_PASSWORD') {
        errorMessage = "Mot de passe incorrect";
        errorDescription = "Vérifiez votre mot de passe et réessayez.";
      } else if (error.message === 'INVALID_EMAIL') {
        errorMessage = "Email invalide";
        errorDescription = "Format d'email incorrect.";
      } else if (error.message === 'TOO_MANY_REQUESTS') {
        errorMessage = "Trop de tentatives";
        errorDescription = "Réessayez plus tard.";
      } else if (error.code === 'auth/user-not-found') {
        errorMessage = "Email incorrect";
        errorDescription = "Aucun compte associé à cet email.";
      } else if (error.code === 'auth/wrong-password') {
        errorMessage = "Mot de passe incorrect";
        errorDescription = "Vérifiez votre mot de passe et réessayez.";
      } else if (error.code === 'auth/invalid-email') {
        errorMessage = "Email invalide";
        errorDescription = "Format d'email incorrect.";
      } else if (error.code === 'auth/too-many-requests') {
        errorMessage = "Trop de tentatives";
        errorDescription = "Réessayez plus tard.";
      } else if (error.code === 'auth/user-disabled' || error.message === ADMIN_ACCOUNT_DISABLED) {
        errorMessage = "Compte désactivé";
        errorDescription = "Contactez un super administrateur.";
      }

      toast.error(errorMessage, {
        description: errorDescription,
        style: {
          background: "#ef4444",
          color: "white",
          border: "none"
        },
        duration: 4000
      });
    }
  };

  return {
    mediator,
    form,
    onInvalid,
    onSubmit
  };
};
