"use client"
import AdminFormModal from '@/components/admin/AdminFormModal'
import PublicContactSettingsCard from '@/components/admin/PublicContactSettingsCard'
import MembershipPagination from '@/components/memberships/MembershipPagination'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { PageHero } from '@/components/ui/page-hero'
import { PermissionGate } from '@/components/auth/PermissionGate'
import { downloadAdminCredentialsPdf } from '@/components/admin/adminCredentialsPdf'
import { useMyAccess } from '@/hooks/useMyAccess'
import { useAuditLogger } from '@/hooks/useAuditLog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { ADMIN_ROLE_LABELS, AdminRole, AdminUser, updateAdminDeep } from '@/db/admin.db'
import { useAdminMutations, useAdmins } from '@/hooks/useAdmins'
import { useAuth } from '@/hooks/useAuth'
import { AdminCreateFormData } from '@/schemas/schemas'
import { Ban, Car, CheckCircle2, Edit3, KeyRound, Loader2, Mail, Phone, RefreshCw, Search, Shield, ShieldCheck, Trash2, UserPlus, Users } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import dynamic from 'next/dynamic'
// recharts chargé à la demande (hors bundle initial du dashboard)
const DashboardPieChart = dynamic(() => import('./DashboardPieChart'), { ssr: false })
import { toast } from 'sonner'

type ViewMode = 'grid' | 'list'

interface AdminFiltersUI {
  roles?: AdminRole[]
  isActive?: boolean
  searchQuery?: string
}

function RoleBadge({ role }: { role: AdminRole }) {
  const variants: Record<AdminRole, { bg: string; text: string; dot: string }> = {
    SuperAdmin: { bg: 'bg-purple-50', text: 'text-purple-700', dot: 'bg-purple-500' },
    Admin: { bg: 'bg-blue-50', text: 'text-blue-700', dot: 'bg-blue-500' },
    Secretary: { bg: 'bg-amber-50', text: 'text-amber-700', dot: 'bg-amber-500' },
    AgentRecouvrement: { bg: 'bg-teal-50', text: 'text-teal-700', dot: 'bg-teal-500' },
    AgentProspection: { bg: 'bg-cyan-50', text: 'text-cyan-700', dot: 'bg-cyan-500' },
    GestionnaireVehicules: { bg: 'bg-orange-50', text: 'text-orange-700', dot: 'bg-orange-500' },
  }
  const variant = variants[role]

  return (
    // Libellés longs (« Agent de prospection (espace membre) ») : le badge
    // passe à la ligne au lieu de déborder de la carte.
    <Badge
      variant="outline"
      className={`${variant.bg} ${variant.text} h-auto max-w-full whitespace-normal border-0 py-1 text-left font-medium leading-snug`}
    >
      <span className={`h-2 w-2 shrink-0 rounded-full ${variant.dot} mr-1.5`} />
      <span className="min-w-0 break-words">{ADMIN_ROLE_LABELS[role]}</span>
    </Badge>
  )
}

function AdminSkeleton() {
  return (
    <Card className="h-full">
      <CardContent className="p-4">
        <div className="flex items-start gap-3">
          <Skeleton className="h-10 w-10 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Skeleton className="h-6 w-16" />
        </div>
        <div className="mt-4 flex items-center justify-between">
          <Skeleton className="h-6 w-12" />
          <div className="flex gap-1">
            <Skeleton className="h-8 w-8" />
            <Skeleton className="h-8 w-8" />
            <Skeleton className="h-8 w-8" />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

const COLORS = {
  SuperAdmin: '#8b5cf6',
  Admin: '#3b82f6',
  Secretary: '#f59e0b',
  AgentRecouvrement: '#14b8a6',
  GestionnaireVehicules: '#f97316',
  AgentProspection: '#0891b2',
  active: '#10b981',
  inactive: '#ef4444'
}

export default function AdminDashboard() {
  const { user } = useAuth()
  const [filters, setFilters] = useState<AdminFiltersUI>({})
  const [currentPage, setCurrentPage] = useState(1)
  const [itemsPerPage, setItemsPerPage] = useState(12)
  const [search, setSearch] = useState('')
  const [isCreateOpen, setIsCreateOpen] = useState(false)
  const [isEditOpen, setIsEditOpen] = useState(false)
  const [adminToEdit, setAdminToEdit] = useState<AdminUser | null>(null)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [adminToDelete, setAdminToDelete] = useState<AdminUser | null>(null)
  const [isDeleting, setIsDeleting] = useState(false)
  const [adminToReset, setAdminToReset] = useState<AdminUser | null>(null)
  const [isResetting, setIsResetting] = useState(false)
  // Réinitialiser un mot de passe d'admin est réservé au SuperAdmin (vérifié aussi côté serveur).
  const { isSuperAdmin } = useMyAccess()

  const { data, isLoading, error, refetch } = useAdmins(
    {
      roles: filters.roles,
      isActive: filters.isActive,
      searchQuery: filters.searchQuery,
      orderByField: 'createdAt',
      orderByDirection: 'desc',
    },
    currentPage,
    itemsPerPage
  )

  const { updateMutation, deleteMutation } = useAdminMutations()
  const { log } = useAuditLogger()

  useEffect(() => {
    setCurrentPage(1)
  }, [filters])

  const admins: AdminUser[] = data?.data || []

  const stats = useMemo(() => {
    const total = admins.length
    const byRole: Record<AdminRole, number> = {
      SuperAdmin: 0,
      Admin: 0,
      Secretary: 0,
      AgentRecouvrement: 0,
      GestionnaireVehicules: 0,
      AgentProspection: 0,
    }
    let active = 0
    admins.forEach((a) => {
      if (a.isActive) active += 1
      for (const r of a.roles || []) {
        if (r in byRole) byRole[r as AdminRole] += 1
      }
    })

    // Data pour les graphiques
    const roleData = Object.entries(byRole).map(([role, count]) => ({
      name: ADMIN_ROLE_LABELS[role as AdminRole],
      value: count,
      color: COLORS[role as AdminRole]
    })).filter(item => item.value > 0)

    const statusData = [
      { name: 'Actifs', value: active, color: COLORS.active },
      { name: 'Inactifs', value: total - active, color: COLORS.inactive }
    ].filter(item => item.value > 0)

    return { total, active, byRole, roleData, statusData }
  }, [admins])

  const handleRefresh = async () => {
    await refetch()
    toast.success('✅ Données actualisées')
  }

  const handleCreateOpen = () => setIsCreateOpen(true)
  const handleCreateSubmit = async (values: AdminCreateFormData) => {
    try {
      // La création est gérée intégralement dans AdminFormModal (Auth + Firestore).
      // Ici, on force juste un rafraîchissement pour mettre la liste à jour.
      await refetch()
      toast.success('Administrateur créé')
      log({
        action: 'create',
        module: 'admins',
        moduleLabel: 'Administration',
        targetType: 'administrateur',
        description: `Création de l'administrateur ${values.firstName} ${values.lastName}`.trim(),
      })
    } catch {
      toast.error("Erreur lors de la création de l'administrateur")
    }
  }

  const handleToggleActive = async (admin: AdminUser) => {
    const nextActive = !admin.isActive
    if (!nextActive && admin.id === user?.uid) {
      toast.error('Vous ne pouvez pas désactiver votre propre compte.')
      return
    }
    try {
      await updateMutation.mutateAsync({ id: admin.id, updates: { isActive: nextActive } })
      // Désactiver aussi le compte de connexion : sans cela, la personne garde
      // ses sessions et son accès direct aux données.
      const authResp = await fetch('/api/firebase/auth/update-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: admin.id, disabled: !nextActive }),
      })
      if (!authResp.ok && authResp.status !== 404) {
        toast.error(nextActive
          ? 'Fiche réactivée, mais la connexion reste bloquée. Réessayez.'
          : 'Fiche désactivée, mais la connexion n’a pas pu être bloquée. Réessayez.')
        await refetch()
        return
      }
      toast.success(nextActive ? 'Compte réactivé' : 'Compte désactivé : connexion bloquée')
      log({
        action: 'update',
        module: 'admins',
        moduleLabel: 'Administration',
        targetType: 'administrateur',
        targetId: admin.id,
        description: `${nextActive ? 'Activation' : 'Désactivation'} de l'administrateur ${admin.firstName} ${admin.lastName}`,
      })
    } catch {
      toast.error('Erreur de mise à jour')
    }
  }

  const handleOpenEdit = (admin: AdminUser) => {
    setAdminToEdit(admin)
    setIsEditOpen(true)
  }

  const handleSubmitEdit = async (values: any) => {
    if (!adminToEdit) return
    try {
      const updates: Partial<AdminUser> = {
        firstName: values.firstName,
        lastName: values.lastName,
        birthDate: values.birthDate,
        civility: values.civility as any,
        gender: values.gender as any,
        email: values.email?.trim() ? values.email.trim() : undefined,
        contacts: values.contacts,
        roles: values.roles as any,
        photoURL: values.photoURL ?? null,
        photoPath: values.photoPath ?? null,
        updatedBy: user?.uid || 'SuperAdmin'
      }
      await updateAdminDeep(adminToEdit.id, {
        ...updates,
        updateAuth: {
          displayName: `${values.firstName} ${values.lastName}`.trim(),
          photoURL: values.photoURL ?? undefined,
          phoneNumber: values.contacts?.[0],
        },
      })
      toast.success('Administrateur mis à jour')
      log({
        action: 'update',
        module: 'admins',
        moduleLabel: 'Administration',
        targetType: 'administrateur',
        targetId: adminToEdit.id,
        description: `Modification de l'administrateur ${values.firstName} ${values.lastName}`.trim(),
      })
    } catch {
      toast.error("Erreur lors de la mise à jour de l'administrateur")
    } finally {
      setIsEditOpen(false)
      setAdminToEdit(null)
    }
  }

  const handleDelete = async (admin: AdminUser) => {
    try {
      // Supprimer côté Auth (uid = matricule/id)
      await fetch('/api/firebase/auth/delete-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uid: admin.id }),
      })
      // Supprimer dans notre collection admins/users listés
      await deleteMutation.mutateAsync(admin.id)
      toast.success('Administrateur supprimé')
      log({
        action: 'delete',
        module: 'admins',
        moduleLabel: 'Administration',
        targetType: 'administrateur',
        targetId: admin.id,
        description: `Suppression de l'administrateur ${admin.firstName} ${admin.lastName}`,
      })
    } catch {
      toast.error('Erreur lors de la suppression')
    }
  }

  const openDeleteConfirm = (admin: AdminUser) => {
    setAdminToDelete(admin)
    setIsDeleteOpen(true)
  }

  const confirmDelete = async () => {
    if (!adminToDelete) return
    try {
      setIsDeleting(true)
      await handleDelete(adminToDelete)
      setIsDeleteOpen(false)
      setAdminToDelete(null)
    } finally {
      setIsDeleting(false)
    }
  }

  /** Nouveau mot de passe temporaire pour l'admin, remis dans un PDF ; il devra le changer à la connexion. */
  const confirmResetPassword = async () => {
    if (!adminToReset) return
    setIsResetting(true)
    try {
      const response = await fetch('/api/auth/admin/reset-admin-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ adminId: adminToReset.id }),
      })
      const data = (await response.json().catch(() => ({}))) as {
        email?: string | null
        temporaryPassword?: string
        error?: string
      }
      if (!response.ok || !data.temporaryPassword) {
        throw new Error(data.error || 'Échec de la réinitialisation')
      }
      await downloadAdminCredentialsPdf({
        matricule: adminToReset.id,
        email: data.email ?? adminToReset.email ?? null,
        temporaryPassword: data.temporaryPassword,
      })
      toast.success('Mot de passe réinitialisé', {
        description: "Le PDF des identifiants a été téléchargé : remettez-le à l'administrateur.",
      })
      log({
        action: 'update',
        module: 'admins',
        moduleLabel: 'Administration',
        targetType: 'administrateur',
        targetId: adminToReset.id,
        description: `Réinitialisation du mot de passe de ${adminToReset.firstName} ${adminToReset.lastName}`.trim(),
      })
      setAdminToReset(null)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Échec de la réinitialisation')
    } finally {
      setIsResetting(false)
    }
  }

  const handleApplySearch = () => {
    setFilters((prev) => ({ ...prev, searchQuery: search.trim() || undefined }))
  }

  return (
    <div className="max-w-7xl mx-auto space-y-6 p-4 md:p-6">
      <PageHero
        icon={Shield}
        title="Gestion des Administrateurs"
        subtitle={`${data?.pagination.totalItems.toLocaleString() || 0} administrateurs au total`}
        rightSlot={(
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={isLoading}
              className="h-9 border-white/30 bg-white/10 text-white hover:bg-white/20"
            >
              <RefreshCw className={`h-4 w-4 mr-2 ${isLoading ? 'animate-spin' : ''}`} />
              Actualiser
            </Button>
            <PermissionGate permission="admins.manage">
              <Button size="sm" onClick={handleCreateOpen} className="h-9 bg-white text-[#234D65] hover:bg-white/90">
                <UserPlus className="h-4 w-4 mr-2" />
                Nouvel Admin
              </Button>
            </PermissionGate>
          </div>
        )}
      />

      {/* Statistiques compactes - alignées avec caisse imprévue */}
      <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-8 gap-2">
        {[
          { title: 'Total', value: stats.total, color: '#234D65', icon: Users },
          { title: 'Actifs', value: stats.active, color: '#10b981', icon: CheckCircle2 },
          { title: 'Inactifs', value: stats.total - stats.active, color: '#ef4444', icon: Ban },
          { title: 'Super Admins', value: stats.byRole.SuperAdmin, color: '#8b5cf6', icon: ShieldCheck },
          { title: 'Admins', value: stats.byRole.Admin, color: '#3b82f6', icon: Shield },
          { title: 'Secrétaires', value: stats.byRole.Secretary, color: '#f59e0b', icon: Edit3 },
          { title: 'Chargés de relance', value: stats.byRole.AgentRecouvrement, color: '#14b8a6', icon: Users },
          { title: 'Assurances et prospections', value: stats.byRole.GestionnaireVehicules, color: '#f97316', icon: Car },
        ].map((stat, i) => (
          <div
            key={i}
            className="group flex items-center gap-2 rounded-xl border border-gray-100 bg-white px-2.5 py-2 shadow-sm hover:shadow-md hover:border-gray-200 transition-all duration-200"
          >
            <div
              className="p-1.5 rounded-lg shrink-0 transition-transform duration-200 group-hover:scale-110"
              style={{ backgroundColor: `${stat.color}15`, color: stat.color }}
            >
              <stat.icon className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1 leading-tight">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500 truncate">{stat.title}</p>
              <p className="text-sm font-black text-gray-900 tabular-nums truncate">{stat.value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Graphiques de répartition */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Graphique des rôles */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Répartition par Rôles</CardTitle>
          </CardHeader>
          <CardContent className="p-6 pt-0">
            {stats.roleData.length > 0 ? (
              <DashboardPieChart data={stats.roleData} />
            ) : (
              <div className="h-48 flex items-center justify-center text-gray-500">
                Aucune donnée à afficher
              </div>
            )}
            <div className="flex flex-wrap gap-3 mt-4">
              {stats.roleData.map((item, index) => (
                <div key={index} className="flex items-center gap-2">
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-sm text-gray-600">
                    {item.name} ({item.value})
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Graphique du statut */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-lg">Statut d'Activité</CardTitle>
          </CardHeader>
          <CardContent className="p-6 pt-0">
            {stats.statusData.length > 0 ? (
              <DashboardPieChart data={stats.statusData} />
            ) : (
              <div className="h-48 flex items-center justify-center text-gray-500">
                Aucune donnée à afficher
              </div>
            )}
            <div className="flex flex-wrap gap-3 mt-4">
              {stats.statusData.map((item, _index) => (
                <div key={_index} className="flex items-center gap-2">
                  <div
                    className="w-3 h-3 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  <span className="text-sm text-gray-600">
                    {item.name} ({item.value})
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Réglage du numéro WhatsApp public (membre + invité) */}
      <PermissionGate permission="settings.manage">
        <PublicContactSettingsCard />
      </PermissionGate>

      {/* Filtres */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-4">
            <div className="flex-1 flex items-center gap-2">
              <Input
                placeholder="Rechercher par nom ou email..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleApplySearch()}
                className="max-w-sm"
              />
              <Button variant="outline" onClick={handleApplySearch} size="sm">
                <Search className="w-4 h-4" />
              </Button>
            </div>

            <div className="flex items-center gap-2">
              <Select
                onValueChange={(val) =>
                  setFilters((prev) => ({
                    ...prev,
                    roles: val === 'all' ? undefined : ([val] as AdminRole[]),
                  }))
                }
              >
                <SelectTrigger className="w-[140px]">
                  <SelectValue placeholder="Rôle" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous les rôles</SelectItem>
                  <SelectItem value="SuperAdmin">{ADMIN_ROLE_LABELS.SuperAdmin}</SelectItem>
                  <SelectItem value="Admin">{ADMIN_ROLE_LABELS.Admin}</SelectItem>
                  <SelectItem value="Secretary">{ADMIN_ROLE_LABELS.Secretary}</SelectItem>
                  <SelectItem value="AgentRecouvrement">{ADMIN_ROLE_LABELS.AgentRecouvrement}</SelectItem>
                  <SelectItem value="AgentProspection">{ADMIN_ROLE_LABELS.AgentProspection}</SelectItem>
                  <SelectItem value="GestionnaireVehicules">{ADMIN_ROLE_LABELS.GestionnaireVehicules}</SelectItem>
                </SelectContent>
              </Select>

              <Select
                onValueChange={(val) =>
                  setFilters((prev) => ({ ...prev, isActive: val === 'all' ? undefined : val === 'active' }))
                }
              >
                <SelectTrigger className="w-[120px]">
                  <SelectValue placeholder="Statut" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tous</SelectItem>
                  <SelectItem value="active">Actifs</SelectItem>
                  <SelectItem value="inactive">Inactifs</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Liste des administrateurs */}
      {error ? (
        (() => {
          console.error('Erreur chargement administrateurs:', error); return (
            <Alert variant="destructive">
              <AlertDescription>
                Une erreur est survenue lors du chargement des administrateurs
                {error instanceof Error ? `: ${error.message}` : ''}
              </AlertDescription>
            </Alert>
          )
        })()
      ) : isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {[...Array(8)].map((_, i) => (
            <AdminSkeleton key={i} />
          ))}
        </div>
      ) : admins.length > 0 ? (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {admins.map((admin) => (
              <Card key={admin.id} className="group flex min-w-0 flex-col rounded-2xl border border-gray-100 bg-white shadow-sm transition-all duration-200 hover:border-gray-200 hover:shadow-md">
                <CardContent className="flex flex-1 flex-col gap-3 p-4 pt-5">
                  {/* En-tête : photo, nom et identifiant ; le rôle a sa propre
                      ligne pour ne plus pousser le nom hors de la carte. */}
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar className="h-10 w-10 flex-shrink-0">
                      <AvatarImage
                        src={admin.photoURL ?? undefined}
                        alt={`${admin.firstName} ${admin.lastName}`}
                      />
                      <AvatarFallback className="bg-gray-100 text-gray-600 font-medium text-sm">
                        {`${admin.firstName?.[0] ?? ''}${admin.lastName?.[0] ?? ''}`.toUpperCase() || 'AD'}
                      </AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <h3
                        className="truncate font-medium text-gray-900"
                        title={`${admin.firstName} ${admin.lastName}`}
                      >
                        {admin.firstName} {admin.lastName}
                      </h3>
                      <p className="truncate text-xs text-gray-500" title={admin.id}>
                        #{admin.id}
                      </p>
                    </div>
                  </div>
                  {admin.roles && admin.roles.length > 0 && (
                    <div className="min-w-0">
                      <RoleBadge role={admin.roles[0]} />
                    </div>
                  )}
                  <div className="min-w-0 space-y-1">
                    {admin.email && (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Mail className="h-3 w-3 shrink-0 text-gray-400" />
                        <span className="min-w-0 truncate text-xs text-gray-600" title={admin.email}>
                          {admin.email}
                        </span>
                      </div>
                    )}
                    {admin.contacts?.[0] && (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Phone className="h-3 w-3 shrink-0 text-gray-400" />
                        <span className="min-w-0 truncate text-xs text-gray-600">{admin.contacts[0]}</span>
                      </div>
                    )}
                  </div>
                  <div className="mt-auto flex items-center justify-between border-t border-gray-100 pt-3">
                    <Badge
                      variant={admin.isActive ? 'default' : 'secondary'}
                      className={`text-xs ${admin.isActive
                        ? 'bg-green-50 text-green-700 border-green-200'
                        : 'bg-gray-100 text-gray-600 border-gray-200'
                        }`}
                    >
                      {admin.isActive ? 'Actif' : 'Inactif'}
                    </Badge>

                    <PermissionGate
                      permission="admins.manage"
                      fallback={<span className="text-[11px] text-gray-400">Lecture seule</span>}
                    >
                      <div className="flex items-center">
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleOpenEdit(admin)}
                          className="h-8 w-8 p-0"
                          aria-label={`Modifier ${admin.firstName} ${admin.lastName}`}
                          title="Modifier"
                        >
                          <Edit3 className="w-4 h-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => handleToggleActive(admin)}
                          className="h-8 w-8 p-0"
                          aria-label={`${admin.isActive ? 'Désactiver' : 'Activer'} ${admin.firstName} ${admin.lastName}`}
                          title={admin.isActive ? 'Désactiver' : 'Activer'}
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </Button>
                        {isSuperAdmin && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setAdminToReset(admin)}
                            className="h-8 w-8 p-0 text-[#234D65]"
                            title="Réinitialiser le mot de passe"
                            aria-label={`Réinitialiser le mot de passe de ${admin.firstName} ${admin.lastName}`}
                          >
                            <KeyRound className="w-4 h-4" />
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => openDeleteConfirm(admin)}
                          className="h-8 w-8 p-0 text-red-600 hover:text-red-700"
                          aria-label={`Supprimer ${admin.firstName} ${admin.lastName}`}
                          title="Supprimer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </PermissionGate>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {data && data.pagination.totalItems > itemsPerPage && (
            <Card>
              <CardContent className="p-4">
                <MembershipPagination
                  pagination={data.pagination}
                  onPageChange={(p) => {
                    setCurrentPage(p)
                    window.scrollTo({ top: 0, behavior: 'smooth' })
                  }}
                  onItemsPerPageChange={(n) => {
                    setItemsPerPage(n)
                    setCurrentPage(1)
                  }}
                  isLoading={isLoading}
                />
              </CardContent>
            </Card>
          )}
        </>
      ) : (
        <Card>
          <CardContent className="text-center py-12">
            <div className="mx-auto w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
              <Shield className="h-8 w-8 text-gray-400" />
            </div>
            <h3 className="text-lg font-medium text-gray-900 mb-2">
              Aucun administrateur trouvé
            </h3>
            <p className="text-gray-600 mb-6">
              Commencez par ajouter votre premier administrateur.
            </p>
            <Button onClick={handleCreateOpen} className="bg-[#234D65] hover:bg-[#234D65]/90 text-white">
              <UserPlus className="h-4 w-4 mr-2" />
              Ajouter un administrateur
            </Button>
          </CardContent>
        </Card>
      )}

      <AdminFormModal
        isOpen={isCreateOpen}
        onClose={() => setIsCreateOpen(false)}
        onSubmit={handleCreateSubmit}
      />
      {adminToEdit && (
        <AdminFormModal
          isOpen={isEditOpen}
          onClose={() => {
            setIsEditOpen(false)
            setAdminToEdit(null)
          }}
          onSubmit={handleSubmitEdit}
          mode="edit"
          initialValues={adminToEdit}
        />
      )}

      {/* Confirmation de réinitialisation du mot de passe */}
      <Dialog open={!!adminToReset} onOpenChange={(open) => !open && !isResetting && setAdminToReset(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Réinitialiser le mot de passe</DialogTitle>
            <DialogDescription>
              Un nouveau mot de passe temporaire sera généré pour
              {adminToReset ? ` ${adminToReset.firstName} ${adminToReset.lastName} (#${adminToReset.id})` : ''} et
              téléchargé dans un PDF à lui remettre. Son mot de passe actuel ne fonctionnera plus et il devra en
              choisir un nouveau à sa prochaine connexion.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAdminToReset(null)} disabled={isResetting}>Annuler</Button>
            <Button onClick={confirmResetPassword} disabled={isResetting} className="bg-[#234D65] hover:bg-[#1a3a4d]">
              {isResetting ? (
                <span className="inline-flex items-center"><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Réinitialisation...</span>
              ) : (
                'Réinitialiser'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation de suppression */}
      <Dialog open={isDeleteOpen} onOpenChange={setIsDeleteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirmer la suppression</DialogTitle>
            <DialogDescription>
              Êtes-vous sûr de vouloir supprimer l'administrateur
              {adminToDelete ? ` ${adminToDelete.firstName} ${adminToDelete.lastName} (#${adminToDelete.id})` : ''} ?
              Cette action est irréversible.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDeleteOpen(false)} disabled={isDeleting}>Annuler</Button>
            <Button variant="destructive" onClick={confirmDelete} disabled={isDeleting}>
              {isDeleting ? (
                <span className="inline-flex items-center"><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Suppression...</span>
              ) : (
                'Supprimer'
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}